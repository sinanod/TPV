import { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { subscribeRealtime } from "../lib/realtime";
import { euros } from "../lib/format";
import { Button, Chip, Message } from "../components/ui";
import { PaymentSheet } from "./PaymentSheet";
import { colors } from "../theme";
import type { Category, Order, OrderLine, PaymentRequest, TableInfo } from "../types";

/** Rondas iguales juntas en pantalla: «3× Caña» en vez de tres líneas «1× Caña» */
interface LineGroup {
  key: string;
  lines: OrderLine[];
  qty: number;
  paidQty: number;
}

function groupForDisplay(lines: OrderLine[]): LineGroup[] {
  const groups: LineGroup[] = [];
  const byKey = new Map<string, LineGroup>();
  for (const l of lines) {
    const key = `${l.productId}|${l.unitPrice}|${l.note ?? ""}|${l.status}|${(l.paidQty ?? 0) > 0 ? l.id : ""}`;
    const g = byKey.get(key);
    if (g) {
      g.lines.push(l);
      g.qty += l.qty;
      g.paidQty += l.paidQty ?? 0;
    } else {
      const created = { key, lines: [l], qty: l.qty, paidQty: l.paidQty ?? 0 };
      byKey.set(key, created);
      groups.push(created);
    }
  }
  return groups;
}

type Props = { table: TableInfo; zoneName: string; onClose: (message?: string) => void };

export function OrderScreen({ table, zoneName, onClose }: Props) {
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const closed = useRef(false);

  const close = useCallback(
    (message?: string) => {
      closed.current = true;
      onClose(message);
    },
    [onClose],
  );

  /**
   * Solo al entrar se abre la mesa si no tiene cuenta. En las recargas en
   * directo, que no haya cuenta es que se cerró en otro sitio (otro camarero,
   * el TPV o un pago desde el móvil del cliente).
   */
  const load = useCallback(
    async (openIfMissing: boolean) => {
      try {
        const cats = await api.categories();
        let current = await api.orderForTable(table.id);
        if (!current) {
          if (!openIfMissing) {
            if (!closed.current) close("La cuenta de esta mesa se ha cerrado");
            return;
          }
          await api.openTable(table.id);
          current = await api.orderForTable(table.id);
        }
        setCategories(cats);
        setCategoryId((id) => id ?? cats[0]?.id ?? null);
        setOrder(current);
        setError(null);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [table.id, close],
  );

  useEffect(() => {
    load(true);
    return subscribeRealtime(() => !closed.current && load(false));
  }, [load]);

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (paying) setPaying(false);
      else close();
      return true;
    });
    return () => sub.remove();
  }, [paying, close]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const add = (productId: number) =>
    order &&
    run(async () => {
      setNotice(null);
      setOrder(await api.addLine(order.id, productId));
    });

  const remove = (lineId: number) => order && run(async () => setOrder(await api.deleteLine(order.id, lineId)));

  const send = () =>
    order &&
    run(async () => {
      const { prints } = await api.send(order.id);
      setOrder((await api.orderForTable(table.id)) ?? order);
      // Un plato que no se imprime no sale de cocina: hay que avisar al camarero
      const failed = prints.filter((p) => !p.ok);
      if (failed.length) {
        setError(failed.map((p) => `No se imprimió en ${p.printerName}: ${p.error ?? "error"}. Reinténtalo desde el TPV.`).join("\n"));
      }
      setNotice(prints.length && !failed.length ? `Enviado a ${prints.map((p) => p.printerName).join(" y ")}` : null);
    });

  const release = () =>
    order &&
    run(async () => {
      await api.release(order.id);
      close("Mesa liberada");
    });

  /** Cobro total o parcial. Devuelve la cuenta para que el cobro calcule la siguiente parte. */
  async function pay(body: PaymentRequest): Promise<Order | null> {
    if (!order) return null;
    setBusy(true);
    try {
      const r = await api.pay(order.id, body);
      const change = r.change > 0 ? ` · Cambio: ${euros(r.change)}` : "";
      if (r.invoice) {
        const printIssue = r.receiptPrint && !r.receiptPrint.ok ? ` · El ticket no se imprimió (${r.receiptPrint.error})` : "";
        close(`${zoneName} · Mesa ${table.number} cobrada · Factura ${r.invoice.numSerie}${change}${printIssue}`);
        return null;
      }
      setOrder(r.order);
      const last = r.order.payments[r.order.payments.length - 1];
      setNotice(`Cobrado ${euros(last?.amount ?? 0)} · Pendiente ${euros(r.order.pending)}${change}`);
      return r.order;
    } finally {
      setBusy(false);
    }
  }

  const products = categories.find((c) => c.id === categoryId)?.products ?? [];
  const lines = order?.lines ?? [];
  const hasPending = lines.some((l) => l.status === "PENDING");
  const isEmpty = !!order && lines.length === 0 && order.payments.length === 0;

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <Pressable onPress={() => close()} accessibilityRole="button" accessibilityLabel="Volver a mesas" hitSlop={12}>
          <Text style={styles.link}>‹ Mesas</Text>
        </Pressable>
        <View style={{ alignItems: "center" }}>
          <Text style={styles.title}>Mesa {table.number}</Text>
          <Text style={styles.muted}>{zoneName}</Text>
        </View>
        <View style={{ width: 64 }} />
      </View>

      {loading ? (
        <Text style={[styles.muted, { padding: 16 }]}>Cargando…</Text>
      ) : (
        <>
          <View style={{ paddingHorizontal: 12, paddingTop: 10 }}>
            {error && !paying && <Message kind="error">{error}</Message>}
            {notice && <Message kind="success">{notice}</Message>}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={{ paddingHorizontal: 12 }}>
            {categories.map((c) => (
              <Chip key={c.id} label={c.name} active={c.id === categoryId} onPress={() => setCategoryId(c.id)} />
            ))}
          </ScrollView>

          <FlatList
            style={styles.products}
            data={products}
            keyExtractor={(p) => String(p.id)}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => add(item.id)}
                disabled={busy || !item.available}
                accessibilityRole="button"
                accessibilityLabel={`Añadir ${item.name}`}
                style={({ pressed }) => [styles.productRow, pressed && { backgroundColor: colors.surface2 }, !item.available && { opacity: 0.4 }]}
              >
                <Text style={styles.text}>{item.name}</Text>
                <Text style={styles.text}>{item.available ? euros(item.price) : "Agotado"}</Text>
              </Pressable>
            )}
            ListEmptyComponent={<Text style={[styles.muted, { padding: 12 }]}>Esta familia no tiene productos.</Text>}
          />

          <View style={styles.ticket}>
            <Text style={styles.section}>Comanda</Text>
            <FlatList
              data={groupForDisplay(lines)}
              keyExtractor={(g) => g.key}
              renderItem={({ item: g }) => {
                const l = g.lines[0];
                const paidQty = g.paidQty;
                const paid = paidQty <= 0 ? "" : paidQty >= g.qty ? " · pagado" : ` · ${paidQty} pagado${paidQty > 1 ? "s" : ""}`;
                return (
                  <View style={styles.lineRow}>
                    <Text style={[styles.text, { flex: 1 }]}>
                      {g.qty}× {l.product.name}
                      {l.note ? ` (${l.note})` : ""}
                      <Text style={styles.muted}>
                        {l.status === "PENDING" ? " · sin enviar" : ""}
                        {paid}
                      </Text>
                    </Text>
                    <Text style={styles.text}>{euros(g.qty * l.unitPrice)}</Text>
                    {l.status === "PENDING" && paidQty === 0 && (
                      <Pressable onPress={() => remove(g.lines[g.lines.length - 1].id)} disabled={busy} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Quitar un ${l.product.name}`}>
                        <Text style={styles.remove}>Quitar</Text>
                      </Pressable>
                    )}
                  </View>
                );
              }}
              ListEmptyComponent={<Text style={styles.muted}>Toca un producto para añadirlo.</Text>}
            />
            <View style={styles.totals}>
              <Text style={styles.total}>Total {euros(order?.total ?? 0)}</Text>
              {!!order && order.paid > 0 && <Text style={styles.total}>Pendiente {euros(order.pending)}</Text>}
            </View>
            <View style={styles.actions}>
              <Button title="Enviar" onPress={send} disabled={!hasPending} busy={busy && !paying} style={{ flex: 1 }} />
              {isEmpty ? (
                <Button title="Liberar mesa" kind="secondary" onPress={release} disabled={busy} style={{ flex: 1 }} />
              ) : (
                <Button
                  title="Cobrar"
                  kind="secondary"
                  onPress={() => {
                    setError(null);
                    setNotice(null);
                    setPaying(true);
                  }}
                  disabled={busy || !order || order.pending <= 0}
                  style={{ flex: 1 }}
                />
              )}
            </View>
          </View>
        </>
      )}

      {paying && order && <PaymentSheet order={order} busy={busy} onPay={pay} onClose={() => setPaying(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.surface2,
  },
  title: { color: colors.text, fontSize: 20, fontWeight: "700" },
  link: { color: colors.accent, fontSize: 16, fontWeight: "600", width: 64 },
  muted: { color: colors.muted, fontSize: 13 },
  text: { color: colors.text, fontSize: 16 },
  chips: { flexGrow: 0, paddingVertical: 8 },
  products: { flex: 1, paddingHorizontal: 12 },
  productRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 14, paddingHorizontal: 4 },
  separator: { height: 1, backgroundColor: colors.surface2 },
  ticket: {
    flex: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  section: { color: colors.text, fontSize: 17, fontWeight: "700", marginBottom: 6 },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  remove: { color: colors.error, fontSize: 14 },
  totals: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  total: { color: colors.text, fontSize: 17, fontWeight: "700" },
  actions: { flexDirection: "row", gap: 10, paddingBottom: 12 },
});
