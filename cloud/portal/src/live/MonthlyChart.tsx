import { useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { Dashboard } from "../types";
import { money } from "../lib/format";
import { axisEuros, MONTHS, MONTHS_LONG } from "./format";
import { useWidth } from "./useWidth";

const HEIGHT = 260;
const M = { top: 12, right: 4, bottom: 28, left: 48 };

/** Escala redonda: 0 / 2.500 / 5.000 / 7.500 / 10.000 */
function niceScale(max: number) {
  if (max <= 0) return { top: 1000, ticks: [0, 250, 500, 750, 1000] };
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * pow).find((s) => s >= rough)!;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}

/** Columna con la punta redondeada (4px) y recta en la base */
function bar(x: number, y: number, w: number, h: number) {
  if (h <= 0) return "";
  const r = Math.min(4, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/** Ventas cobradas por mes: este año en azul, el anterior en gris para comparar. */
export function MonthlyChart({ monthly, currentMonth }: { monthly: Dashboard["monthly"]; currentMonth: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const width = useWidth(wrap);
  const [active, setActive] = useState<number | null>(null);
  const { year, months } = monthly;
  const max = Math.max(...months.map((m) => Math.max(m.revenue, m.previous)));
  const { top, ticks } = niceScale(max);

  const plotW = Math.max(120, width - M.left - M.right);
  const plotH = HEIGHT - M.top - M.bottom;
  const band = plotW / 12;
  const barW = Math.max(4, Math.min(18, (band - 10) / 2));
  const y = (v: number) => M.top + plotH - (v / top) * plotH;
  const empty = max <= 0;

  const tip = active !== null ? months[active] : null;
  const tipLeft = active !== null ? M.left + band * active + band / 2 : 0;

  return (
    <div className="chart">
      <div className="chart-legend small">
        <span>
          <i className="swatch current" /> {year}
        </span>
        <span>
          <i className="swatch previous" /> {year - 1}
        </span>
      </div>
      <div className="chart-plot" ref={wrap} onPointerLeave={() => setActive(null)}>
        <svg width={width} height={HEIGHT} role="img" aria-label={`Ventas por mes de ${year} comparadas con ${year - 1}`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={M.left + plotW} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="tick" textAnchor="end" dominantBaseline="middle">
                {axisEuros(t)}
              </text>
            </g>
          ))}
          {months.map((m, i) => {
            const x0 = M.left + band * i + (band - (barW * 2 + 2)) / 2;
            const future = i + 1 > currentMonth;
            return (
              <g
                key={m.month}
                className={`month${active === i ? " active" : ""}`}
                tabIndex={0}
                aria-label={`${MONTHS_LONG[i]}: ${year} ${money(m.revenue)}, ${year - 1} ${money(m.previous)}`}
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                <rect x={M.left + band * i} y={M.top} width={band} height={plotH} className="hit" />
                <path d={bar(x0, y(m.previous), barW, y(0) - y(m.previous))} className="bar previous" />
                {!future && <path d={bar(x0 + barW + 2, y(m.revenue), barW, y(0) - y(m.revenue))} className="bar current" />}
                <text x={M.left + band * i + band / 2} y={HEIGHT - 8} className={`tick${i + 1 === currentMonth ? " now" : ""}`} textAnchor="middle">
                  {band < 34 ? MONTHS[i].charAt(0).toUpperCase() : MONTHS[i]}
                </text>
              </g>
            );
          })}
          <line x1={M.left} x2={M.left + plotW} y1={y(0)} y2={y(0)} className="baseline" />
        </svg>
        {tip && (
          <div className="chart-tip" style={{ left: Math.min(Math.max(tipLeft, 90), width - 90) }} role="status">
            <strong>{MONTHS_LONG[active!]}</strong>
            <span>
              <i className="key current" />
              <b>{money(tip.revenue)}</b> {year}
            </span>
            <span>
              <i className="key previous" />
              <b>{money(tip.previous)}</b> {year - 1}
            </span>
          </div>
        )}
        {empty && <p className="chart-empty muted small">Aún no hay ventas cobradas este año ni el anterior.</p>}
      </div>
      <details className="table-view">
        <summary>
          <ChevronRight size={15} strokeWidth={1.9} aria-hidden />
          Ver como tabla
        </summary>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Mes</th>
                <th className="num">{year}</th>
                <th className="num">{year - 1}</th>
              </tr>
            </thead>
            <tbody>
              {months.map((m, i) => (
                <tr key={m.month}>
                  <td>{MONTHS_LONG[i]}</td>
                  <td className="num">{money(m.revenue)}</td>
                  <td className="num">{money(m.previous)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
