import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, Chip, Field, Message } from "../components/ui";
import { euros, isEmail, parseEuros, share, toInput } from "../lib/format";
import { groupLines, selectionCents, toItems } from "../lib/items";
import { colors } from "../theme";
import type { Order, PaymentRequest } from "../types";

const METHOD_LABEL: Record<string, string> = { CASH: "Efectivo", CARD: "Tarjeta", ONLINE: "Pago móvil" };

type Props = {
  order: Order;
  busy: boolean;
  /** Devuelve la cuenta actualizada, o null si este pago la ha cerrado */
  onPay: (body: PaymentRequest) => Promise<Order | null>;
  onClose: () => void;
};

/**
 * Cobro de la mesa: total o por partes (importe libre, a partes iguales o
 * eligiendo artículos), en efectivo con cálculo del cambio o con tarjeta, y
 * con el email del cliente si quiere el ticket. El último pago cierra la
 * cuenta y emite la factura.
 */
export function PaymentSheet({ order, busy, onPay, onClose }: Props) {
  const [method, setMethod] = useState<"CARD" | "CASH">("CARD");
  const [byItems, setByItems] = useState(false);
  const [amount, setAmount] = useState(toInput(order.pending));
  const [ways, setWays] = useState("");
  const [tendered, setTendered] = useState("");
  const [email, setEmail] = useState("");
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [error, setError] = useState<string | null>(null);

  const groups = useMemo(() => groupLines(order.lines), [order.lines]);
  const itemsCents = selectionCents(groups, selected);
  // Si antes se cobró algo por importe, lo pendiente puede ser menos de lo que valen
  const itemsAmount = Math.min(itemsCents, Math.round(order.pending * 100)) / 100;
  const amountValue = byItems ? itemsAmount : parseEuros(amount);
  const tenderedValue = parseEuros(tendered);
  const change =
    method === "CASH" && amountValue !== null && tenderedValue !== null && tenderedValue > amountValue ? tenderedValue - amountValue : 0;
  const isFinal = amountValue !== null && Math.abs(amountValue - order.pending) < 0.005;
  const anySelected = Object.values(selected).some((n) => n > 0);

  function split(text: string) {
    const digits = text.replace(/\D/g, "");
    setWays(digits);
    const n = Number(digits);
    if (n > 1) setAmount(toInput(share(order.pending, n)));
  }

  async function submit() {
    const problem =
      byItems && itemsCents === 0
        ? "Elige qué artículos se pagan"
        : amountValue === null || amountValue <= 0
          ? "Indica un importe mayor que cero"
          : amountValue > order.pending + 0.005
            ? `Lo pendiente es ${euros(order.pending)}`
            : method === "CASH" && tenderedValue !== null && tenderedValue < amountValue
              ? "El efectivo entregado no cubre el importe"
              : email.trim() && !isEmail(email.trim())
                ? "El email no es válido"
                : null;
    setError(problem);
    if (problem || amountValue === null) return;
    try {
      const updated = await onPay({
        method,
        ...(byItems ? { items: toItems(groups, selected) } : { amount: amountValue }),
        ...(method === "CASH" && tenderedValue !== null ? { tendered: tenderedValue } : {}),
        ...(email.trim() ? { email: email.trim() } : {}),
      });
      if (!updated) return;
      // Al dividir, la siguiente parte se calcula con los que quedan por pagar
      const remaining = Number(ways || 0) - 1;
      setWays(remaining > 1 ? String(remaining) : "");
      setAmount(toInput(remaining > 1 ? share(updated.pending, remaining) : updated.pending));
      setSelected({});
      setTendered("");
      setEmail("");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={() => {
        if (!busy) onClose();
      }} presentationStyle="pageSheet">
      <SafeAreaView style={styles.sheet} edges={["top", "bottom"]}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.header}>
            <Text style={styles.title}>Cobrar</Text>
            <Pressable onPress={onClose} disabled={busy} accessibilityRole="button" hitSlop={12}>
              <Text style={styles.link}>Cancelar</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Row label="Total" value={order.total} />
            {order.paid > 0 && <Row label="Ya pagado" value={order.paid} />}
            <Row label="Pendiente" value={order.pending} strong />
            {order.payments
              .filter((p) => p.amount > 0)
              .map((p) => (
                <Text key={p.id} style={styles.muted}>
                  {METHOD_LABEL[p.method] ?? p.method} · {euros(p.amount)}
                  {p.items?.length ? ` · ${p.items.reduce((n, i) => n + i.qty, 0)} artículo(s)` : ""}
                  {p.email ? ` · ${p.email}` : ""}
                </Text>
              ))}

            <View style={styles.chips}>
              <Chip label="Tarjeta" active={method === "CARD"} onPress={() => setMethod("CARD")} />
              <Chip label="Efectivo" active={method === "CASH"} onPress={() => setMethod("CASH")} />
            </View>
            <View style={styles.chips}>
              <Chip label="Importe" active={!byItems} onPress={() => setByItems(false)} />
              <Chip label="Por artículos" active={byItems} onPress={() => setByItems(true)} disabled={!groups.length} />
            </View>

            {byItems ? (
              <View style={{ marginBottom: 12 }}>
                <View style={styles.pickerHead}>
                  <Text style={styles.muted}>Toca lo que paga este cliente</Text>
                  <Pressable
                    onPress={() => setSelected(anySelected ? {} : Object.fromEntries(groups.map((g) => [g.key, g.available])))}
                    hitSlop={8}
                  >
                    <Text style={styles.link}>{anySelected ? "Ninguno" : "Todo"}</Text>
                  </Pressable>
                </View>
                {groups.map((g) => {
                  const n = Math.min(selected[g.key] ?? 0, g.available);
                  const set = (v: number) => setSelected((s) => ({ ...s, [g.key]: Math.max(0, Math.min(v, g.available)) }));
                  return (
                    <View key={g.key} style={[styles.item, n > 0 && { backgroundColor: colors.accentSoft }]}>
                      <Pressable style={{ flex: 1 }} onPress={() => set(n + 1)} accessibilityRole="button" accessibilityLabel={`Añadir un ${g.name}`}>
                        <Text style={styles.text}>
                          {g.name}
                          {g.note ? ` · ${g.note}` : ""}
                        </Text>
                        <Text style={styles.muted}>
                          {g.available} sin pagar · {euros(g.unitCents / 100)}
                        </Text>
                      </Pressable>
                      <Stepper label="−" onPress={() => set(n - 1)} disabled={n === 0} />
                      <Text style={styles.count}>{n}</Text>
                      <Stepper label="+" onPress={() => set(n + 1)} disabled={n >= g.available} />
                    </View>
                  );
                })}
                <Text style={styles.amount}>
                  Importe: {euros(itemsAmount)}
                  {itemsCents / 100 > itemsAmount ? " (solo queda eso por pagar)" : ""}
                </Text>
              </View>
            ) : (
              <>
                <Field label="Importe de este pago" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" selectTextOnFocus />
                <Field label="Dividir entre (nº de personas)" value={ways} onChangeText={split} keyboardType="number-pad" maxLength={2} />
              </>
            )}
            {method === "CASH" && (
              <Field label="Entregado (para el cambio)" value={tendered} onChangeText={setTendered} keyboardType="decimal-pad" />
            )}
            {change > 0 && <Text style={styles.amount}>Cambio: {euros(change)}</Text>}
            <Field
              label="Email del cliente para el ticket (opcional)"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {error && <Message kind="error">{error}</Message>}
          </ScrollView>
          <View style={styles.footer}>
            <Button
              title={`Cobrar ${euros(amountValue ?? 0)}${isFinal ? " y cerrar" : ""}`}
              onPress={submit}
              busy={busy}
            />
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

function Row({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  const style = strong ? styles.strong : styles.text;
  return (
    <View style={styles.row}>
      <Text style={style}>{label}</Text>
      <Text style={style}>{euros(value)}</Text>
    </View>
  );
}

function Stepper({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={[styles.stepper, disabled && { opacity: 0.35 }]}>
      <Text style={styles.stepperText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface2,
  },
  title: { color: colors.text, fontSize: 20, fontWeight: "700" },
  link: { color: colors.accent, fontSize: 16, fontWeight: "600" },
  body: { padding: 16, maxWidth: 560, width: "100%", alignSelf: "center" },
  row: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2 },
  text: { color: colors.text, fontSize: 16 },
  strong: { color: colors.text, fontSize: 18, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 13 },
  chips: { flexDirection: "row", marginTop: 12 },
  pickerHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 12, marginBottom: 6 },
  item: { flexDirection: "row", alignItems: "center", gap: 8, padding: 8, borderRadius: 8, marginBottom: 4 },
  count: { color: colors.text, fontSize: 18, fontWeight: "700", minWidth: 28, textAlign: "center" },
  stepper: {
    width: 40,
    height: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  stepperText: { color: colors.text, fontSize: 20 },
  amount: { color: colors.text, fontSize: 18, fontWeight: "700", marginVertical: 8 },
  footer: { padding: 16, borderTopWidth: 1, borderTopColor: colors.surface2 },
});
