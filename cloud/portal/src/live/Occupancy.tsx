import type { Dashboard } from "../types";
import { percentPlain } from "./format";

/** Mesas ocupadas por zona, con una barra que separa ocupadas y las que piden la cuenta. */
export function Occupancy({ zones }: { zones: Dashboard["zones"] }) {
  if (!zones.length) return <p className="muted">Sin zonas todavía.</p>;
  const total = zones.reduce(
    (acc, z) => ({ tables: acc.tables + z.tables, occupied: acc.occupied + z.occupied, bill: acc.bill + z.billRequested }),
    { tables: 0, occupied: 0, bill: 0 },
  );
  const rows = zones.map((z) => ({ key: z.id, name: z.name, tables: z.tables, occupied: z.occupied, bill: z.billRequested }));

  return (
    <div className="occupancy">
      <div className="occ-total">
        <strong>{total.occupied + total.bill}</strong>
        <span className="muted">de {total.tables} mesas ocupadas</span>
        <span className="occ-pct">{total.tables ? percentPlain.format((total.occupied + total.bill) / total.tables) : "—"}</span>
      </div>
      <ul className="occ-list">
        {rows.map((r) => {
          const busy = r.occupied + r.bill;
          return (
            <li key={r.key}>
              <div className="occ-row">
                <span>{r.name}</span>
                <span className="muted small">
                  {busy} de {r.tables}
                  {r.bill > 0 && ` · ${r.bill} ${r.bill === 1 ? "pide" : "piden"} la cuenta`}
                </span>
              </div>
              <div
                className="occ-bar"
                role="img"
                aria-label={`${r.name}: ${r.occupied} ocupadas y ${r.bill} pidiendo la cuenta de ${r.tables} mesas`}
              >
                {r.tables > 0 && r.occupied > 0 && <span className="occ-occupied" style={{ width: `${(r.occupied / r.tables) * 100}%` }} />}
                {r.tables > 0 && r.bill > 0 && <span className="occ-bill" style={{ width: `${(r.bill / r.tables) * 100}%` }} />}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
