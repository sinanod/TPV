import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { onSessionEnded } from "./src/lib/api";
import { clearLogin, getSession, loadSession } from "./src/lib/session";
import { LoginScreen } from "./src/screens/LoginScreen";
import { TablesScreen } from "./src/screens/TablesScreen";
import { OrderScreen } from "./src/screens/OrderScreen";
import { colors } from "./src/theme";
import type { TableInfo } from "./src/types";

type Route =
  | { name: "loading" }
  | { name: "login"; notice: string | null }
  | { name: "tables"; flash: string | null }
  | { name: "order"; table: TableInfo; zoneName: string };

export default function App() {
  const [route, setRoute] = useState<Route>({ name: "loading" });

  useEffect(() => {
    loadSession().then((s) => setRoute(s.token ? { name: "tables", flash: null } : { name: "login", notice: null }));
    // Desactivado en el TPV, sin licencia o sesión caducada: a la entrada, con el motivo
    onSessionEnded((message) => setRoute({ name: "login", notice: message }));
  }, []);

  // El aviso de cobro/cierre se va solo
  const flash = route.name === "tables" ? route.flash : null;
  useEffect(() => {
    if (!flash) return;
    const timer = setTimeout(() => setRoute((r) => (r.name === "tables" ? { ...r, flash: null } : r)), 8000);
    return () => clearTimeout(timer);
  }, [flash]);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <SafeAreaView style={styles.root}>
        {route.name === "loading" && (
          <View style={styles.center}>
            <ActivityIndicator color={colors.muted} />
          </View>
        )}
        {route.name === "login" && (
          <LoginScreen notice={route.notice} onLoggedIn={() => setRoute({ name: "tables", flash: null })} />
        )}
        {route.name === "tables" && (
          <TablesScreen
            userName={getSession().user?.name ?? ""}
            flash={route.flash}
            onSelect={(table, zoneName) => setRoute({ name: "order", table, zoneName })}
            onLogout={async () => {
              await clearLogin();
              setRoute({ name: "login", notice: null });
            }}
          />
        )}
        {route.name === "order" && (
          <OrderScreen
            key={route.table.id}
            table={route.table}
            zoneName={route.zoneName}
            onClose={(message) => setRoute({ name: "tables", flash: message ?? null })}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
});
