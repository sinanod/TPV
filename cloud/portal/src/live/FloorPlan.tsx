import { useEffect, useMemo, useState } from "react";
import type { FloorTable, FloorZone } from "../types";
import { money, TABLE_STATUS } from "../lib/format";
import { elapsed } from "./format";

/** Plano del salón en directo: cada mesa con su estado, el tiempo que lleva abierta y lo que va de cuenta. */
export function FloorPlan({ zones }: { zones: FloorZone[] }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Por defecto, la zona con más movimiento
  const busiest = useMemo(
    () =>
      [...zones].sort(
        (a, b) => b.tables.filter((t) => t.status !== "FREE").length - a.tables.filter((t) => t.status !== "FREE").length,
      )[0]?.id ?? null,
    [zones],
  );
  const [zoneId, setZoneId] = useState<string | null>(null);
  const zone = zones.find((z) => z.id === zoneId) ?? zones.find((z) => z.id === busiest) ?? zones[0];

  if (!zones.length || !zone) {
    return (
      <div className="empty-state">
        <p>Aún no hay mesas.</p>
        <p className="muted small">
          Crea tus zonas y mesas en <a href="#floor">Salón</a> y aquí verás cuáles están ocupadas.
        </p>
      </div>
    );
  }

  return (
    <>
      {zones.length > 1 && (
        <div className="segmented" role="tablist" aria-label="Zona">
          {zones.map((z) => {
            const busy = z.tables.filter((t) => t.status !== "FREE").length;
            return (
              <button
                key={z.id}
                role="tab"
                aria-selected={z.id === zone.id}
                className={z.id === zone.id ? "active" : undefined}
                onClick={() => setZoneId(z.id)}
              >
                {z.name}
                <span className="count">{busy}</span>
              </button>
            );
          })}
        </div>
      )}
      {zone.tables.length === 0 ? (
        <p className="muted">Esta zona no tiene mesas.</p>
      ) : (
        <div className="floor-grid" role="list">
          {zone.tables.map((t) => (
            <TableTile key={t.id} table={t} now={now} />
          ))}
        </div>
      )}
      <div className="legend small">
        <span>
          <span className="dot status-free" /> Libre
        </span>
        <span>
          <span className="dot status-occupied" /> Ocupada
        </span>
        <span>
          <span className="dot status-bill_requested" /> Pide la cuenta
        </span>
      </div>
    </>
  );
}

function TableTile({ table: t, now }: { table: FloorTable; now: number }) {
  const o = t.openOrder;
  const status = t.status.toLowerCase();
  const time = o ? elapsed(o.openedAt, now) : null;
  const label = o
    ? `Mesa ${t.number}, ${TABLE_STATUS[t.status].toLowerCase()}, abierta hace ${time}, ${money(o.total)}${o.waiterName ? `, atiende ${o.waiterName}` : ""}`
    : `Mesa ${t.number}, libre, ${t.capacity} comensales`;
  return (
    <div className={`floor-table status-${status}`} role="listitem" aria-label={label} title={o?.waiterName ? `Atiende ${o.waiterName}` : undefined}>
      <span className="ft-number">{t.number}</span>
      {o ? (
        <>
          <span className="ft-time">{t.status === "BILL_REQUESTED" ? "Pide la cuenta" : time}</span>
          <span className="ft-total">{money(o.total)}</span>
        </>
      ) : (
        <span className="ft-time">{t.status === "FREE" ? `Libre · ${t.capacity} pax` : TABLE_STATUS[t.status]}</span>
      )}
    </div>
  );
}
