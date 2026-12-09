import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { startOfDay } from "../lib/dates";
import { money } from "../lib/format";
import { useResource } from "../lib/useResource";
import { LoadState, PageHeader } from "../components/common";
import { StatTile } from "./StatTile";
import { FloorPlan } from "./FloorPlan";
import { Occupancy } from "./Occupancy";
import { MonthlyChart } from "./MonthlyChart";
import { BestSellers } from "./BestSellers";
import { OpenOrders } from "./OpenOrders";
import { Devices } from "./Devices";
import { greeting, longToday, sameDayLastWeek } from "./format";

export function LivePage() {
  const overview = useResource(() => api.overview(startOfDay(new Date())), [
    "live:updated",
    "config:updated",
    "devices:updated",
  ]);
  const dashboard = useResource(api.dashboard, ["live:updated", "config:updated"]);
  const floor = useResource(api.floor, ["live:updated", "config:updated"]);
  const orders = useResource(api.openOrders, ["live:updated"]);

  // El saludo y la comparación cambian con la hora aunque no lleguen eventos
  const [now, setNow] = useState(() => new Date());
  const reloadDashboard = dashboard.reload;
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
      if (document.visibilityState === "visible") reloadDashboard();
    }, 5 * 60_000);
    return () => clearInterval(timer);
  }, [reloadDashboard]);

  const d = dashboard.data;
  const o = overview.data;
  const online = o?.devices.some((dev) => dev.online) ?? false;
  const against = sameDayLastWeek(now);
  const zoneOfTable = new Map(floor.data?.flatMap((z) => z.tables.map((t) => [t.id, z.name] as const)));
  const madridMonth = Number(new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", month: "numeric" }).format(now));

  return (
    <div className="dashboard">
      <PageHeader
        title={greeting(now)}
        subtitle={
          <>
            {longToday(now)}
            {o && (
              <span className={`live-pill${online ? "" : " off"}`}>
                <span className={`dot ${online ? "online" : "offline"}`} />
                {online ? "En directo" : o.devices.length ? "TPV sin conexión" : "Sin TPV vinculado"}
              </span>
            )}
          </>
        }
      />

      <LoadState error={dashboard.error} loading={!d} />
      {d && (
        <section className="stat-grid" aria-label="Resumen de hoy">
          <StatTile
            hero
            label="Ventas de hoy"
            value={money(d.today.revenue)}
            compare={{ now: d.today.revenue, before: d.weekAgo.revenue, against }}
          />
          <StatTile label="Tickets cobrados" value={d.today.tickets} compare={{ now: d.today.tickets, before: d.weekAgo.tickets, against }} />
          <StatTile
            label="Ticket medio"
            value={money(d.today.averageTicket)}
            compare={{ now: d.today.averageTicket, before: d.weekAgo.averageTicket, against }}
          />
          <StatTile
            label="Pendiente de cobro"
            value={money(d.open.total)}
            hint={d.open.count === 1 ? "1 cuenta abierta" : `${d.open.count} cuentas abiertas`}
          />
        </section>
      )}

      <div className="dash-grid">
        <section className="panel span-2">
          <div className="panel-header">
            <h2>Salón ahora</h2>
          </div>
          <LoadState error={floor.error} loading={!floor.data} />
          {floor.data && <FloorPlan zones={floor.data} />}
        </section>
        <section className="panel">
          <div className="panel-header">
            <h2>Ocupación</h2>
          </div>
          {d && <Occupancy zones={d.zones} />}
        </section>

        <section className="panel span-2">
          <div className="panel-header">
            <div>
              <h2>Ventas por mes</h2>
              <p className="muted small">Lo cobrado cada mes, comparado con el año anterior</p>
            </div>
          </div>
          {d && <MonthlyChart monthly={d.monthly} currentMonth={madridMonth} />}
        </section>
        <section className="panel">
          <div className="panel-header">
            <div>
              <h2>Lo más pedido hoy</h2>
              <p className="muted small">Unidades, con lo cobrado y lo que está en mesa</p>
            </div>
          </div>
          {d && <BestSellers items={d.bestSellers.slice(0, 6)} />}
        </section>

        <section className="panel span-2">
          <div className="panel-header">
            <h2>Cuentas abiertas</h2>
            {orders.data && orders.data.length > 0 && <span className="badge">{orders.data.length}</span>}
          </div>
          <LoadState error={orders.error} loading={!orders.data} />
          {orders.data && <OpenOrders orders={orders.data} zoneOfTable={zoneOfTable} />}
        </section>
        <section className="panel wide-md">
          <div className="panel-header">
            <h2>TPV del local</h2>
          </div>
          {o && <Devices devices={o.devices} onChange={overview.reload} />}
        </section>
      </div>
    </div>
  );
}
