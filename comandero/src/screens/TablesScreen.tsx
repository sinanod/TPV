import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { api } from "../lib/api";
import { subscribeRealtime } from "../lib/realtime";
import { euros } from "../lib/format";
import { Message } from "../components/ui";
import { colors } from "../theme";
import type { DashboardSummary, TableInfo, Zone } from "../types";

const STATUS: Record<TableInfo["status"], { label: string; color: string }> = {
  FREE: { label: "Libre", color: colors.free },
  OCCUPIED: { label: "Ocupada", color: colors.occupied },
  BILL_REQUESTED: { label: "Cuenta", color: colors.bill },
};

type Props = { userName: string; flash: string | null; onSelect: (t: TableInfo, zoneName: string) => void; onLogout: () => void };

export function TablesScreen({ userName, flash, onSelect, onLogout }: Props) {
  const [zones, setZones] = useState<Zone[] | null>(null);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [z, s] = await Promise.all([api.zones(), api.summary()]);
      setZones(z);
      setSummary(s);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    load();
    return subscribeRealtime(load);
  }, [load]);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>Mesas</Text>
          <Text style={styles.muted}>{userName}</Text>
        </View>
        <Pressable onPress={onLogout} accessibilityRole="button" hitSlop={12}>
          <Text style={styles.link}>Salir</Text>
        </Pressable>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.muted}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        {flash && <Message kind="success">{flash}</Message>}
        {error && <Message kind="error">{error}</Message>}
        {summary && (
          <View style={styles.summary}>
            <Kpi value={euros(summary.revenueToday)} label="Ventas hoy" />
            <Kpi value={String(summary.tables.occupied + summary.tables.billRequested)} label="Ocupadas" />
            <Kpi value={String(summary.tables.free)} label="Libres" />
          </View>
        )}
        {!zones && !error && <Text style={styles.muted}>Cargando…</Text>}
        {zones?.map((zone) => (
          <View key={zone.id} style={{ marginBottom: 8 }}>
            <Text style={styles.zone}>{zone.name.toUpperCase()}</Text>
            <View style={styles.grid}>
              {zone.tables.map((t) => (
                <Pressable
                  key={t.id}
                  onPress={() => onSelect(t, zone.name)}
                  accessibilityRole="button"
                  accessibilityLabel={`${zone.name}, mesa ${t.number}, ${STATUS[t.status].label}`}
                  style={({ pressed }) => [styles.tile, { backgroundColor: STATUS[t.status].color }, pressed && { opacity: 0.8 }]}
                >
                  <Text style={styles.tileNumber}>{t.number}</Text>
                  <Text style={styles.tileLabel}>{STATUS[t.status].label}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function Kpi({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ alignItems: "center", flex: 1 }}>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.muted}>{label}</Text>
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
  title: { color: colors.text, fontSize: 22, fontWeight: "700" },
  muted: { color: colors.muted, fontSize: 13 },
  link: { color: colors.accent, fontSize: 16, fontWeight: "600" },
  content: { padding: 16, paddingBottom: 32 },
  summary: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: 12,
    paddingVertical: 12,
    marginBottom: 16,
  },
  kpiValue: { color: colors.text, fontSize: 18, fontWeight: "700" },
  zone: { color: colors.muted, fontSize: 13, fontWeight: "600", letterSpacing: 0.5, marginBottom: 8 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  tile: {
    width: 96,
    height: 84,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  tileNumber: { color: "#fff", fontSize: 26, fontWeight: "700" },
  tileLabel: { color: "#fff", fontSize: 13 },
});
