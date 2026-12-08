import { useEffect, useRef, useState } from "react";
import { Login } from "./components/Login";
import { FloorPlan } from "./components/FloorPlan";
import { OrderPanel } from "./components/OrderPanel";
import { SummaryBar } from "./components/SummaryBar";
import { Notices } from "./components/Notices";
import { PrintAlerts } from "./components/PrintAlerts";
import { TicketsPanel } from "./components/TicketsPanel";
import { OnlineOrdersPanel } from "./components/OnlineOrdersPanel";
import { HandheldsPanel } from "./components/HandheldsPanel";
import { newOrderChime } from "./lib/sound";
import { euros, notify } from "./lib/notify";
import { api, getStoredUser, getToken, SESSION_ENDED_EVENT, setStoredUser, setToken } from "./lib/api";
import { getSocket, disconnectSocket } from "./lib/socket";
import type { Category, DashboardSummary, OnlineOrdersResponse, Table, User, Zone } from "./types";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [zones, setZones] = useState<Zone[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [selectedTable, setSelectedTable] = useState<Table | null>(null);
  const [showTickets, setShowTickets] = useState(false);
  const [online, setOnline] = useState<OnlineOrdersResponse | null>(null);
  const [showOnline, setShowOnline] = useState(false);
  const [showHandhelds, setShowHandhelds] = useState(false);
  const loadOnline = () => api.onlineOrders().then(setOnline).catch(() => {});

  const zonesRef = useRef<Zone[]>([]);
  zonesRef.current = zones;

  async function loadAll() {
    const [zonesRes, categoriesRes, summaryRes] = await Promise.all([
      api.zones(),
      api.categories(),
      api.dashboardSummary(),
    ]);
    setZones(zonesRes);
    setCategories(categoriesRes);
    setSummary(summaryRes);
  }

  useEffect(() => {
    const storedUser = getStoredUser();
    if (!getToken() || !storedUser) return;
    // Sesión previa: intentamos recuperar el estado; si el token caducó, se
    // volverá a pedir login en el primer fallo de loadAll().
    loadAll()
      .then(() => setUser(storedUser))
      .catch(() => {
        setToken(null);
        setStoredUser(null);
      });
  }, []);

  useEffect(() => {
    if (!user) return;
    loadAll();

    const socket = getSocket();
    const refresh = () => loadAll();
    socket.on("table:updated", refresh);
    socket.on("order:updated", refresh);
    socket.on("order:closed", refresh);
    socket.on("order:sent", refresh);
    socket.on("config:updated", refresh);
    const onOnlinePayment = (e: { tableId: number; amountCents: number; refundCents: number }) => {
      const table = zonesRef.current.flatMap((z) => z.tables).find((t) => t.id === e.tableId);
      const where = table ? `Mesa ${table.number}` : "una mesa";
      notify("success", `Pago desde el móvil en ${where}: ${euros(e.amountCents / 100)}`, { duration: 15000 });
      if (e.refundCents > 0) {
        notify("error", `Hay que devolver ${euros(e.refundCents / 100)} de un pago móvil en ${where} (la cuenta ya estaba cobrada)`);
      }
      refresh();
    };
    socket.on("payment:online", onOnlinePayment);
    // Pedido online nuevo: ya ha salido la comanda en cocina; aviso sonoro y en pantalla
    const onNewOrder = (e: { number: number }) => {
      newOrderChime();
      notify("success", `Nuevo pedido online nº ${e.number}: la comanda ya está en cocina`, { duration: 15000 });
      loadOnline();
    };
    socket.on("online-order:new", onNewOrder);
    socket.on("online-orders:updated", loadOnline);
    socket.on("config:updated", loadOnline);
    loadOnline();

    return () => {
      socket.off("payment:online", onOnlinePayment);
      socket.off("online-order:new", onNewOrder);
      socket.off("online-orders:updated", loadOnline);
      socket.off("config:updated", loadOnline);
      socket.off("table:updated", refresh);
      socket.off("order:updated", refresh);
      socket.off("order:closed", refresh);
      socket.off("order:sent", refresh);
      socket.off("config:updated", refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Este dispositivo se ha desactivado o se ha quedado sin licencia
  useEffect(() => {
    const onEnded = (e: Event) => {
      handleLogout();
      notify("error", (e as CustomEvent<string>).detail, { duration: 15000 });
    };
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
  }, []);

  function handleLogout() {
    setToken(null);
    setStoredUser(null);
    disconnectSocket();
    setUser(null);
    setSelectedTable(null);
  }

  if (!user) {
    return (
      <Login
        onLogin={(u) => {
          setStoredUser(u);
          setUser(u);
        }}
      />
    );
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>TPV — {user.name || "Panel de control"}</h1>
        <div className="header-actions">
          <PrintAlerts />
          {online?.state.linked && (online.state.enabled || online.orders.length > 0) && (
            <button className="online-orders-button" onClick={() => setShowOnline(true)}>
              Pedidos online
              {(() => {
                const pending = online.orders.filter((o) => o.fulfillment === "RECEIVED" || o.fulfillment === "READY").length;
                return pending > 0 ? <span className="count-badge">{pending}</span> : null;
              })()}
              {online.state.paused && <span className="paused-tag">en pausa</span>}
            </button>
          )}
          <button className="link" onClick={() => setShowTickets(true)}>
            Tickets
          </button>
          {user.role === "ADMIN" && (
            <button className="link" onClick={() => setShowHandhelds(true)}>
              Comanderos
            </button>
          )}
          <button className="link" onClick={handleLogout}>
            Salir
          </button>
        </div>
      </header>
      <SummaryBar summary={summary} />
      <div className="app-body">
        <FloorPlan zones={zones} onSelectTable={setSelectedTable} selectedTableId={selectedTable?.id} />
        {selectedTable && (
          <OrderPanel
            table={selectedTable}
            categories={categories}
            onClose={() => setSelectedTable(null)}
          />
        )}
      </div>
      {showTickets && <TicketsPanel onClose={() => setShowTickets(false)} />}
      {showHandhelds && <HandheldsPanel onClose={() => setShowHandhelds(false)} />}
      {showOnline && online && (
        <OnlineOrdersPanel data={online} onChanged={loadOnline} onClose={() => setShowOnline(false)} />
      )}
      <Notices />
    </div>
  );
}
