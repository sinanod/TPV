import { useState } from "react";
import type { OnlineOrder, OnlineOrderStatus } from "../types";
import { api } from "../lib/api";
import { formatDateTime, formatMadridDate, formatMadridTime, formatTime, moneyCents } from "../lib/format";
import { toast } from "../lib/notify";
import { Kpi } from "../components/common";

export const ONLINE_ORDER_STATUS: Record<OnlineOrderStatus, string> = {
  PAID: "Pagado · esperando al TPV",
  ACCEPTED: "En preparación",
  READY: "Listo para recoger",
  PICKED_UP: "Recogido",
  CANCELLED: "Cancelado",
  FAILED: "No llegó al TPV",
};

const ACTIVE: OnlineOrderStatus[] = ["PAID", "ACCEPTED", "READY"];
const LOST: OnlineOrderStatus[] = ["CANCELLED", "FAILED"];

export const refundFailed = (o: OnlineOrder) => o.refundStatus === "FAILED";

const when = (iso: string, multiDay: boolean) => (multiDay ? formatDateTime(iso) : formatTime(iso));

function Refund({ order, onRetried }: { order: OnlineOrder; onRetried: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!order.refundStatus) {
    return LOST.includes(order.status) ? <span className="small muted">Sin cobro que devolver</span> : null;
  }
  if (order.refundStatus === "DONE") return <span className="badge ok">Devuelto</span>;
  if (order.refundStatus === "PENDING") return <span className="badge warn">Devolución en curso</span>;

  async function retry() {
    setBusy(true);
    try {
      const r = await api.retryOrderRefund(order.id);
      if (r.refundStatus === "DONE") toast(`Pedido ${order.number}: dinero devuelto`);
      else toast(`La devolución ha vuelto a fallar: ${r.refundError ?? "error de la pasarela"}`, "error");
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
    onRetried();
  }

  return (
    <div className="cell-stack">
      <span className="badge danger">Devolución fallida</span>
      {order.refundError && <span className="small error">{order.refundError}</span>}
      <button className="btn small" onClick={retry} disabled={busy}>
        {busy ? "Reintentando…" : "Reintentar devolución"}
      </button>
    </div>
  );
}

export function OnlineOrders({
  orders,
  multiDay,
  onChanged,
}: {
  orders: OnlineOrder[];
  multiDay: boolean;
  onChanged: () => void;
}) {
  const charged = orders.filter((o) => !LOST.includes(o.status));
  const active = orders.filter((o) => ACTIVE.includes(o.status));
  const failedRefunds = orders.filter(refundFailed);
  const today = formatMadridDate(new Date().toISOString());

  return (
    <>
      {failedRefunds.length > 0 && (
        <div className="refund-alert" role="alert">
          <strong>
            {failedRefunds.length === 1
              ? "Una devolución ha fallado"
              : `${failedRefunds.length} devoluciones han fallado`}
          </strong>
          <p className="small">
            Los pedidos cancelados se devuelven automáticamente, pero la pasarela de pago ha rechazado estas
            devoluciones. Reinténtalo o hazlo desde el panel de tu pasarela.
          </p>
        </div>
      )}

      <section className="kpi-grid" aria-label="Resumen de pedidos online">
        <Kpi
          label="Pedidos"
          value={charged.length}
          hint={orders.length > charged.length ? `Y ${orders.length - charged.length} cancelados` : undefined}
        />
        <Kpi label="Importe" value={moneyCents(charged.reduce((s, o) => s + o.totalCents, 0))} />
        <Kpi label="Por entregar" value={active.length} />
      </section>

      <section className="panel" aria-live="polite">
        <h2>Pedidos online para recoger</h2>
        <p className="muted small">
          Se aceptan solos: el TPV imprime la comanda en cocina al recibirlos. Los estados «Listo» y «Recogido» se
          marcan desde el TPV. Si un pedido pagado no llega a ningún TPV en 5 minutos, se cancela y se devuelve el
          dinero automáticamente.
        </p>
        {orders.length === 0 ? (
          <p className="muted">No hay pedidos online en este periodo.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th className="num">Nº</th>
                  <th>Hecho</th>
                  <th>Cliente</th>
                  <th>Recogida</th>
                  <th>Productos</th>
                  <th className="num">Total</th>
                  <th>Estado</th>
                  <th>Devolución</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr
                    key={o.id}
                    data-testid={`order-${o.number}`}
                    className={refundFailed(o) ? "row-refund" : o.status === "PICKED_UP" ? "row-done" : undefined}
                  >
                    <td className="num">
                      <strong>{o.number}</strong>
                    </td>
                    <td>{when(o.createdAt, multiDay)}</td>
                    <td className="wrap">
                      {o.customerName}
                      <span className="block small">
                        <a href={`tel:${o.customerPhone.replace(/\s+/g, "")}`}>{o.customerPhone}</a>
                      </span>
                      <span className="block small muted">{o.customerEmail}</span>
                    </td>
                    <td>
                      <strong>{formatMadridTime(o.pickupAt)}</strong>
                      {formatMadridDate(o.pickupAt) !== today && (
                        <span className="block small muted">{formatMadridDate(o.pickupAt)}</span>
                      )}
                    </td>
                    <td className="wrap">
                      <ul className="order-items">
                        {o.items.map((i) => (
                          <li key={i.productId}>
                            {i.qty}× {i.name}
                          </li>
                        ))}
                      </ul>
                      {o.notes && <em className="block small muted">«{o.notes}»</em>}
                    </td>
                    <td className="num">{moneyCents(o.totalCents)}</td>
                    <td className="wrap">
                      <span className={`badge order-${o.status.toLowerCase()}`}>{ONLINE_ORDER_STATUS[o.status]}</span>
                      {o.cancelReason && LOST.includes(o.status) && (
                        <span className="block small muted">{o.cancelReason}</span>
                      )}
                    </td>
                    <td className="wrap">
                      <Refund order={o} onRetried={onChanged} />
                    </td>
                    <td>
                      <a href={o.trackingUrl} target="_blank" rel="noopener" className="small tracking-link">
                        Seguimiento
                        <span className="visually-hidden"> del pedido {o.number} (se abre en otra pestaña)</span>
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
