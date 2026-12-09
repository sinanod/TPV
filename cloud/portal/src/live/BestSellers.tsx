import type { Dashboard } from "../types";
import { money } from "../lib/format";

/** Lo más pedido hoy, en barras ordenadas: las unidades en la punta y el importe bajo el nombre. */
export function BestSellers({ items }: { items: Dashboard["bestSellers"] }) {
  if (!items.length) {
    return (
      <div className="empty-state">
        <p>Todavía no se ha pedido nada hoy.</p>
        <p className="muted small">En cuanto entren las primeras comandas verás aquí lo que más sale.</p>
      </div>
    );
  }
  const max = Math.max(...items.map((i) => i.qty));
  return (
    <ol className="sellers">
      {items.map((item, i) => (
        <li key={item.name} title={`${item.qty} uds · ${money(item.revenue)}`}>
          <span className="rank">{i + 1}</span>
          <div className="seller-body">
            <div className="seller-head">
              <span className="seller-name">{item.name}</span>
              <span className="muted small">{money(item.revenue)}</span>
            </div>
            <div className="seller-track">
              <span className="seller-area">
                <span className="seller-bar" style={{ width: `${Math.max(3, (item.qty / max) * 100)}%` }} />
              </span>
              <b className="seller-qty">
                {item.qty} <span className="muted">uds</span>
              </b>
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}
