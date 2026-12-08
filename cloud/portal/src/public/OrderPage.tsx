import { useCallback, useEffect, useState } from "react";
import { euros, OrderView, PublicError, PublicOrderStatus, publicApi, telHref } from "./api";

const REFRESH_MS = 10_000;
const FINAL: PublicOrderStatus[] = ["PICKED_UP", "CANCELLED", "FAILED", "EXPIRED"];

const STEPS: { status: PublicOrderStatus; label: string; detail: string }[] = [
  { status: "PAID", label: "Pagado", detail: "Pago recibido" },
  { status: "ACCEPTED", label: "En preparación", detail: "El restaurante ha confirmado tu pedido" },
  { status: "READY", label: "Listo para recoger", detail: "Ya puedes pasar a por él" },
  { status: "PICKED_UP", label: "Recogido", detail: "¡Que aproveche!" },
];

function headline(o: OrderView): { title: string; text: string; tone: "ok" | "wait" | "bad" | "done" } {
  switch (o.status) {
    case "PENDING_PAYMENT":
      if (o.payment?.status === "CANCELLED" || o.payment?.status === "FAILED")
        return { title: "El pago no se ha completado", text: "No se ha cobrado nada y el pedido no se ha enviado.", tone: "bad" };
      return { title: "Pendiente de pago", text: "El pedido no se envía a la cocina hasta que se completa el pago.", tone: "wait" };
    case "PAID":
      return { title: "Pago recibido", text: "Enviando tu pedido a la cocina…", tone: "wait" };
    case "ACCEPTED":
      return {
        title: "¡Pedido confirmado!",
        text: "La cocina ya lo está preparando. Te avisaremos por email cuando esté listo.",
        tone: "ok",
      };
    case "READY":
      return { title: "¡Listo para recoger!", text: "Pasa por el local cuando quieras.", tone: "ok" };
    case "PICKED_UP":
      return { title: "Pedido recogido", text: "¡Gracias y que aproveche!", tone: "done" };
    case "CANCELLED":
      return { title: "Pedido cancelado", text: "El restaurante ha cancelado el pedido.", tone: "bad" };
    case "FAILED":
      return { title: "No se ha podido enviar el pedido", text: "Tu pedido no ha llegado al restaurante.", tone: "bad" };
    case "EXPIRED":
      return { title: "Pedido caducado", text: "No se completó el pago a tiempo. No se ha cobrado nada.", tone: "bad" };
  }
}

function refundText(o: OrderView) {
  const amount = euros(o.totalCents);
  switch (o.refundStatus) {
    case "DONE":
      return `Te hemos devuelto ${amount}. Puede tardar unos días en aparecer en tu cuenta.`;
    case "PENDING":
      return `Estamos devolviéndote ${amount}.`;
    case "FAILED":
      return `Estamos tramitando la devolución de ${amount}. Si tienes dudas, llama al restaurante.`;
    default:
      return `Te devolveremos ${amount}.`;
  }
}

export function OrderPage({ token }: { token: string }) {
  const [order, setOrder] = useState<OrderView | null>(null);
  const [error, setError] = useState<PublicError | null>(null);

  const load = useCallback(async () => {
    try {
      setOrder(await publicApi.order(token));
      setError(null);
    } catch (e) {
      setError(e as PublicError);
    }
  }, [token]);

  const final = order ? FINAL.includes(order.status) : false;
  useEffect(() => {
    load();
    if (final) return;
    const timer = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load, final]);

  useEffect(() => {
    if (order) document.title = `Pedido ${order.number} · ${order.restaurant.name}`;
  }, [order?.number, order?.restaurant.name]);

  if (!order) {
    return (
      <main className="c-page">
        <div className="c-card c-center" role={error ? "alert" : "status"}>
          {error?.status === 404 ? (
            <>
              <h1>Pedido no encontrado</h1>
              <p className="c-muted">Revisa el enlace del email de confirmación.</p>
            </>
          ) : error ? (
            <>
              <p>{error.message}</p>
              <button className="c-btn" onClick={load}>
                Reintentar
              </button>
            </>
          ) : (
            <p className="c-muted">Cargando tu pedido…</p>
          )}
        </div>
      </main>
    );
  }

  const h = headline(order);
  const r = order.restaurant;
  const lost = order.status === "CANCELLED" || order.status === "FAILED";
  const unpaid = order.status === "PENDING_PAYMENT" || order.status === "EXPIRED";
  const reached = STEPS.findIndex((s) => s.status === order.status);
  const showTimeline = reached >= 0;
  const canResumeDemo =
    order.status === "PENDING_PAYMENT" && order.payment?.demo && order.payment.status === "CREATED";

  return (
    <main className="c-page">
      <header className="c-header">
        <p className="c-sub-title">{r.name}</p>
        <h1>Pedido nº {order.number}</h1>
      </header>

      {error && <p className="c-offline">Sin conexión. Reintentando…</p>}

      <section className={`c-card c-order-status ${h.tone}`} aria-live="polite" data-testid="order-status">
        <h2>{h.title}</h2>
        <p>{h.text}</p>
        {lost && order.cancelReason && <p className="c-muted">Motivo: {order.cancelReason}</p>}
        {lost && <p className="c-refund">{refundText(order)}</p>}
        {canResumeDemo && (
          <a className="c-btn primary" href={`/pago-demo/${encodeURIComponent(order.payment!.id)}`}>
            Completar el pago
          </a>
        )}
        {order.status === "PENDING_PAYMENT" && !canResumeDemo && order.payment?.status === "CREATED" && (
          <p className="c-wait c-muted">Esperando la confirmación del pago…</p>
        )}
        {(order.status === "EXPIRED" ||
          (order.status === "PENDING_PAYMENT" && (order.payment?.status === "CANCELLED" || order.payment?.status === "FAILED"))) && (
          <a className="c-btn" href={`/r/${encodeURIComponent(r.slug)}`}>
            Volver a la carta
          </a>
        )}
      </section>

      {showTimeline && (
        <section className="c-card" aria-label="Estado del pedido">
          <ol className="c-timeline">
            {STEPS.map((s, i) => {
              const state = i < reached ? "done" : i === reached ? "current" : "todo";
              return (
                <li key={s.status} className={state} aria-current={state === "current" ? "step" : undefined}>
                  <span className="c-timeline-dot" aria-hidden="true">
                    {state === "done" || (state === "current" && s.status === "PICKED_UP") ? "✓" : i + 1}
                  </span>
                  <span>
                    <strong>{s.label}</strong>
                    {state !== "todo" && <small>{s.detail}</small>}
                    <span className="c-visually-hidden">
                      {state === "done" ? " (hecho)" : state === "current" ? " (estado actual)" : " (pendiente)"}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <section className="c-card" aria-label="Recogida">
        <div className="c-pickup">
          <span className="c-muted">{lost || unpaid ? "Recogida prevista" : "Recógelo hoy a las"}</span>
          <strong className="c-pickup-time">{order.pickupTime}</strong>
          <span className="c-muted">a nombre de {order.customerName}</span>
        </div>
        {r.pickupNote && !lost && (
          <div className="c-pickup-note">
            <strong>Cómo recoger</strong>
            <p>{r.pickupNote}</p>
          </div>
        )}
      </section>

      <section className="c-card" aria-label="Tu pedido">
        <h2>Tu pedido</h2>
        <ul className="c-lines">
          {order.items.map((i, n) => (
            <li key={n}>
              <span className="c-qty">{i.qty}×</span>
              <span className="c-name">{i.name}</span>
              <span className="c-amount">{euros(i.totalCents)}</span>
            </li>
          ))}
        </ul>
        {order.notes && <p className="c-muted">Notas: «{order.notes}»</p>}
        <dl className="c-totals">
          <div className="c-pending">
            <dt>Total</dt>
            <dd>{euros(order.totalCents)}</dd>
          </div>
        </dl>
        {order.payment?.demo && !unpaid && <p className="c-demo-note">Pago de demostración: no se ha cobrado dinero real.</p>}
      </section>

      <section className="c-card" aria-label="Restaurante">
        <h2>{r.name}</h2>
        {r.address && (
          <p>
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${r.name}, ${r.address}`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {r.address}
            </a>
          </p>
        )}
        {r.phone && (
          <p>
            Teléfono: <a href={telHref(r.phone)}>{r.phone}</a>
          </p>
        )}
        <a className="c-btn" href={`/r/${encodeURIComponent(r.slug)}`}>
          Ver la carta
        </a>
      </section>

      <p className="c-foot">{final ? "Guarda este enlace por si lo necesitas." : "Esta página se actualiza sola."}</p>
    </main>
  );
}
