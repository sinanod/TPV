import { useState } from "react";
import { api } from "../lib/api";
import { euros, notify } from "../lib/notify";
import type { OnlineOrder, OnlineOrdersResponse } from "../types";

const time = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });

const STATUS: Record<OnlineOrder["fulfillment"], string> = {
  RECEIVED: "En preparación",
  READY: "Listo para recoger",
  PICKED_UP: "Recogido",
  CANCELLED: "Cancelado",
};

/**
 * Pedidos online para recoger. Se aceptan solos y la comanda ya ha salido
 * en cocina/barra: aquí solo se avisa al cliente de que está listo, se marca
 * como recogido o, si no se puede preparar, se cancela (rectificativa y
 * devolución automática).
 */
export function OnlineOrdersPanel({
  data,
  onChanged,
  onClose,
}: {
  data: OnlineOrdersResponse;
  onChanged: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<number | "pause" | null>(null);
  const [cancelling, setCancelling] = useState<OnlineOrder | null>(null);
  const [reason, setReason] = useState("");

  const active = data.orders.filter((o) => o.fulfillment === "RECEIVED" || o.fulfillment === "READY");
  const done = data.orders.filter((o) => o.fulfillment === "PICKED_UP" || o.fulfillment === "CANCELLED");

  async function run(id: number | "pause", action: () => Promise<unknown>, ok: string) {
    setBusy(id);
    try {
      await action();
      notify("success", ok);
      onChanged();
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "No se pudo completar");
    } finally {
      setBusy(null);
    }
  }

  async function confirmCancel(e: React.FormEvent) {
    e.preventDefault();
    const order = cancelling!;
    await run(order.id, () => api.cancelOnlineOrder(order.id, reason.trim()), `Pedido nº ${order.number} cancelado: se le devuelve el dinero al cliente`);
    setCancelling(null);
    setReason("");
  }

  const card = (o: OnlineOrder) => (
    <li key={o.id} className={`online-order status-${o.fulfillment.toLowerCase()}`}>
      <div className="online-order-head">
        <span className="online-order-number">nº {o.number}</span>
        <span className="online-order-time">Recoger {time(o.pickupAt)}</span>
        <span className={`badge badge-${o.fulfillment.toLowerCase()}`}>{STATUS[o.fulfillment]}</span>
      </div>
      <div className="online-order-customer">
        {o.customerName} · <a href={`tel:${o.customerPhone}`}>{o.customerPhone}</a>
      </div>
      <ul className="online-order-lines">
        {o.lines.map((l, i) => (
          <li key={i}>
            {l.qty}× {l.name}
          </li>
        ))}
      </ul>
      {o.notes && <p className="online-order-notes">Nota: {o.notes}</p>}
      <div className="online-order-foot">
        <span>
          {euros(o.total)} · pagado online{o.invoice ? ` · ${o.invoice}` : ""}
          {o.rectification ? ` · rectificativa ${o.rectification}` : ""}
        </span>
        {(o.fulfillment === "RECEIVED" || o.fulfillment === "READY") && (
          <span className="online-order-actions">
            <button className="secondary" disabled={busy !== null} onClick={() => setCancelling(o)}>
              Cancelar
            </button>
            {o.fulfillment === "RECEIVED" ? (
              <button
                disabled={busy !== null}
                onClick={() => run(o.id, () => api.onlineOrderReady(o.id), `Pedido nº ${o.number}: avisamos al cliente de que está listo`)}
              >
                Listo
              </button>
            ) : (
              <button
                disabled={busy !== null}
                onClick={() => run(o.id, () => api.onlineOrderPickedUp(o.id), `Pedido nº ${o.number} recogido`)}
              >
                Recogido
              </button>
            )}
          </span>
        )}
      </div>
      {cancelling?.id === o.id && (
        <form className="cancel-box" onSubmit={confirmCancel}>
          <p>
            <strong>Cancelar el pedido nº {o.number}</strong>: se emite la factura rectificativa y se le devuelven{" "}
            {euros(o.total)} al cliente automáticamente.
          </p>
          <label>
            Motivo (se le envía al cliente)
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Se nos han acabado las bravas" autoFocus />
          </label>
          <div className="modal-actions">
            <button type="button" className="secondary" onClick={() => setCancelling(null)}>
              Volver
            </button>
            <button type="submit" className="danger" disabled={reason.trim().length < 3 || busy !== null}>
              Cancelar y devolver
            </button>
          </div>
        </form>
      )}
    </li>
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal online-orders-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Pedidos online</h2>
          <button className="link" onClick={onClose}>
            Cerrar
          </button>
        </div>

        {data.state.enabled ? (
          <label className="pause-toggle">
            <input
              type="checkbox"
              checked={data.state.paused}
              disabled={busy !== null}
              onChange={(e) => {
                const paused = e.target.checked;
                void run(
                  "pause",
                  () => api.pauseOnlineOrders(paused),
                  paused ? "Pedidos online en pausa: la web no acepta pedidos nuevos" : "Pedidos online reanudados",
                );
              }}
            />
            Pausar pedidos nuevos (cocina saturada)
          </label>
        ) : (
          <p className="hint">Los pedidos online están desactivados. Se activan desde el portal (Ajustes → Pedidos online).</p>
        )}

        {active.length === 0 && <p className="hint">No hay pedidos pendientes de recoger.</p>}
        <ul className="online-order-list">{active.map(card)}</ul>
        {done.length > 0 && (
          <>
            <h3 className="online-orders-done">Terminados hoy</h3>
            <ul className="online-order-list">{done.map(card)}</ul>
          </>
        )}

      </div>
    </div>
  );
}
