import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import QRCode from "qrcode";
import type { DayKey, OnlineOrdersSettings, Settings, WeeklyHours } from "../types";
import { api } from "../lib/api";
import { copyText } from "../lib/clipboard";
import { toast } from "../lib/notify";
import { useResource } from "../lib/useResource";

type Range = [string, string];
type Week = Record<DayKey, Range[]>;
type Form = { enabled: boolean; prepMinutes: string; hours: Week; pickupNote: string };

const DAYS: { key: DayKey; label: string }[] = [
  { key: "1", label: "Lunes" },
  { key: "2", label: "Martes" },
  { key: "3", label: "Miércoles" },
  { key: "4", label: "Jueves" },
  { key: "5", label: "Viernes" },
  { key: "6", label: "Sábado" },
  { key: "7", label: "Domingo" },
];
const MAX_RANGES = 4;
const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

function toWeek(hours: WeeklyHours | null): Week {
  return Object.fromEntries(DAYS.map(({ key }) => [key, (hours?.[key] ?? []).map(([a, b]) => [a, b] as Range)])) as Week;
}

function formOf(o: OnlineOrdersSettings): Form {
  return { enabled: o.enabled, prepMinutes: String(o.prepMinutes), hours: toWeek(o.hours), pickupNote: o.pickupNote };
}

/** Mismas reglas que el servidor: apertura antes del cierre y tramos sin solaparse. */
function dayError(ranges: Range[]): string | null {
  if (ranges.some(([a, b]) => !a || !b)) return "Completa las horas de cada tramo";
  if (ranges.some(([a, b]) => a >= b)) return "La hora de cierre debe ser posterior a la de apertura";
  const sorted = [...ranges].sort(([a], [b]) => a.localeCompare(b));
  if (sorted.some((r, i) => i > 0 && sorted[i - 1][1] > r[0])) return "Los tramos de un mismo día no pueden solaparse";
  return null;
}

export function OnlineOrdersPanel({ settings, onSaved }: { settings: Settings; onSaved: (s: Settings) => void }) {
  const o = settings.onlineOrders;
  const [form, setForm] = useState<Form>(() => formOf(o));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Pausa pedida y aún sin respuesta del servidor (el interruptor cambia al momento) */
  const [pausing, setPausing] = useState<boolean | null>(null);
  const devices = useResource(() => api.overview(new Date()), ["devices:updated"]);
  const anyDeviceOnline = devices.data?.devices.some((d) => d.online);

  const saved = formOf(o);
  const dirty = JSON.stringify(saved) !== JSON.stringify(form);
  // Si otro (o el TPV, al pausar) cambia los ajustes y aquí no hay nada a medias, se actualiza el formulario
  const savedKey = JSON.stringify(saved);
  const lastSavedKey = useRef(savedKey);
  useEffect(() => {
    if (savedKey === lastSavedKey.current) return;
    const wasClean = JSON.stringify(form) === lastSavedKey.current;
    lastSavedKey.current = savedKey;
    if (wasClean) setForm(JSON.parse(savedKey));
  }, [savedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const dayErrors = Object.fromEntries(DAYS.map(({ key }) => [key, dayError(form.hours[key])])) as Record<
    DayKey,
    string | null
  >;
  const hasHours = DAYS.some(({ key }) => form.hours[key].length > 0);

  const setDay = (day: DayKey, ranges: Range[]) => setForm((f) => ({ ...f, hours: { ...f.hours, [day]: ranges } }));

  function addRange(day: DayKey) {
    const ranges = form.hours[day];
    const last = ranges[ranges.length - 1];
    // Por defecto, comidas; si ya hay un tramo, cenas
    const next: Range = !last ? ["13:00", "16:00"] : last[1] < "20:00" ? ["20:00", "23:30"] : [last[1], last[1]];
    setDay(day, [...ranges, next]);
  }

  function copyToAll(day: DayKey) {
    const ranges = form.hours[day];
    setForm((f) => ({
      ...f,
      hours: Object.fromEntries(DAYS.map(({ key }) => [key, ranges.map(([a, b]) => [a, b] as Range)])) as Week,
    }));
    toast(`Horario del ${DAYS.find((d) => d.key === day)!.label.toLowerCase()} copiado a todos los días`);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const prep = Number(form.prepMinutes);
    if (!Number.isInteger(prep) || prep < 5 || prep > 180) {
      setError("El tiempo de preparación tiene que estar entre 5 y 180 minutos");
      return;
    }
    const bad = DAYS.find(({ key }) => dayErrors[key]);
    if (bad) {
      setError(`Revisa el horario del ${bad.label.toLowerCase()}: ${dayErrors[bad.key]!.toLowerCase()}`);
      return;
    }
    if (form.enabled && !hasHours) {
      setError("Para activar los pedidos online indica en qué horario se aceptan");
      return;
    }
    setBusy(true);
    try {
      const next = await api.saveOnlineOrders({
        enabled: form.enabled,
        paused: o.paused,
        prepMinutes: prep,
        hours: form.hours,
        pickupNote: form.pickupNote.trim(),
      });
      lastSavedKey.current = JSON.stringify(formOf(next.onlineOrders));
      setForm(formOf(next.onlineOrders));
      onSaved(next);
      toast(
        next.onlineOrders.enabled !== o.enabled
          ? next.onlineOrders.enabled
            ? "Pedidos online activados"
            : "Pedidos online desactivados"
          : "Pedidos online guardados",
      );
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  /** La pausa se aplica al momento, con lo que ya estaba guardado (no con cambios a medias). */
  async function togglePause(paused: boolean) {
    setPausing(paused);
    setBusy(true);
    setError(null);
    try {
      const next = await api.saveOnlineOrders({
        enabled: o.enabled,
        paused,
        prepMinutes: o.prepMinutes,
        hours: toWeek(o.hours),
        pickupNote: o.pickupNote,
      });
      onSaved(next);
      toast(paused ? "Pedidos online en pausa" : "Pedidos online reanudados");
    } catch (err) {
      setError((err as Error).message);
    }
    setPausing(null);
    setBusy(false);
  }

  return (
    <section className="panel online-orders" aria-labelledby="online-orders-title">
      <div className="panel-header">
        <h2 id="online-orders-title">Pedidos online</h2>
        <span className={`badge ${!o.enabled ? "" : o.paused ? "warn" : "ok"}`}>
          {!o.enabled ? "Desactivado" : o.paused ? "En pausa" : "Activado"}
        </span>
      </div>
      <p className="small explain">
        Tus clientes piden desde el móvil o desde tu web y <strong>vienen a recogerlo</strong> al local (no hay reparto
        a domicilio). Pagan online al hacer el pedido, la comanda <strong>se imprime sola en cocina</strong> en cuanto
        la recibe el TPV, y el cliente recibe emails con la confirmación y cuando esté listo. Solo se venden los
        productos marcados como «Vender online» en la <a href="#catalog">Carta</a>, y solo si tienen los alérgenos
        declarados.
      </p>

      {!o.paymentsAvailable ? (
        <p className="notice">
          No se pueden activar: el servidor no tiene ninguna pasarela de pago configurada y los pedidos se cobran al
          hacerlos. Pídeselo al proveedor de la plataforma.
        </p>
      ) : (
        o.demoPayments && (
          <p className="notice danger" role="note">
            <strong>Pasarela de DEMOSTRACIÓN.</strong> Los clientes verán una página de pago de prueba y no se cobra
            nada: el restaurante no recibe dinero, pero la cocina sí recibe los pedidos. Úsalo solo para probar.
          </p>
        )
      )}

      <StatusLine settings={o} noDevice={devices.data ? !anyDeviceOnline : false} />

      <form onSubmit={submit} aria-label="Ajustes de pedidos online" className="online-orders-form">
        <div className="switch-row">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={form.enabled}
              disabled={busy || (!o.paymentsAvailable && !form.enabled)}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            />
            Aceptar pedidos online
            {form.enabled !== o.enabled && <span className="hint">(se aplica al guardar)</span>}
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={pausing ?? o.paused}
              disabled={busy || !o.enabled}
              onChange={(e) => togglePause(e.target.checked)}
              aria-describedby="pause-hint"
            />
            Pausar pedidos (cocina saturada)
          </label>
          <span className="hint" id="pause-hint">
            La pausa se aplica al momento. También se puede pausar desde el TPV.
          </span>
        </div>

        <div className="form-grid">
          <label>
            Tiempo de preparación (minutos)
            <input
              type="number"
              min={5}
              max={180}
              step={5}
              value={form.prepMinutes}
              onChange={(e) => setForm((f) => ({ ...f, prepMinutes: e.target.value }))}
              required
              aria-describedby="prep-hint"
            />
            <span className="hint" id="prep-hint">
              La primera hora de recogida que se ofrece es ahora + este tiempo.
            </span>
          </label>
          <label className="span-2">
            Instrucciones de recogida
            <textarea
              value={form.pickupNote}
              onChange={(e) => setForm((f) => ({ ...f, pickupNote: e.target.value }))}
              maxLength={300}
              rows={2}
              placeholder="Pasa por la barra y di tu nombre y número de pedido."
            />
            <span className="hint">Se muestran al cliente al pedir y en la página de seguimiento.</span>
          </label>
        </div>

        <fieldset className="hours-editor">
          <legend>Horario de pedidos</legend>
          <p className="hint">
            Hora de España peninsular. Durante cada tramo se aceptan pedidos para recoger dentro de ese mismo tramo.
            Hasta {MAX_RANGES} tramos por día; un día sin tramos está cerrado.
          </p>
          {DAYS.map(({ key, label }) => {
            const ranges = form.hours[key];
            const err = dayErrors[key];
            return (
              <div className="hours-day" key={key} role="group" aria-label={label} data-testid={`hours-${key}`}>
                <span className="hours-day-name">{label}</span>
                <div className="hours-ranges">
                  {ranges.length === 0 && <span className="muted small">Cerrado</span>}
                  {ranges.map(([open, close], i) => (
                    <div className="hours-range" key={i}>
                      <input
                        type="time"
                        value={open}
                        aria-label={`${label}, tramo ${i + 1}: desde`}
                        aria-invalid={!!err}
                        onChange={(e) => setDay(key, ranges.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))}
                      />
                      <span aria-hidden="true">–</span>
                      <input
                        type="time"
                        value={close}
                        aria-label={`${label}, tramo ${i + 1}: hasta`}
                        aria-invalid={!!err}
                        onChange={(e) => setDay(key, ranges.map((r, j) => (j === i ? [r[0], e.target.value] : r)))}
                      />
                      <button
                        type="button"
                        className="btn small ghost icon"
                        aria-label={`Quitar el tramo ${i + 1} del ${label.toLowerCase()}`}
                        title="Quitar tramo"
                        onClick={() => setDay(key, ranges.filter((_, j) => j !== i))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  {err && (
                    <span className="error small" role="alert">
                      {err}
                    </span>
                  )}
                </div>
                <div className="hours-actions">
                  <button
                    type="button"
                    className="btn small"
                    disabled={ranges.length >= MAX_RANGES}
                    onClick={() => addRange(key)}
                    aria-label={`Añadir tramo al ${label.toLowerCase()}`}
                  >
                    + Tramo
                  </button>
                  <button
                    type="button"
                    className="btn small ghost"
                    onClick={() => copyToAll(key)}
                    disabled={!!err}
                    aria-label={`Copiar el horario del ${label.toLowerCase()} a todos los días`}
                  >
                    Copiar a todos los días
                  </button>
                </div>
              </div>
            );
          })}
        </fieldset>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          {dirty && (
            <button type="button" className="btn ghost" onClick={() => setForm(saved)} disabled={busy}>
              Descartar cambios
            </button>
          )}
          <button className="btn primary" disabled={busy || !dirty}>
            {busy ? "Guardando…" : "Guardar pedidos online"}
          </button>
        </div>
      </form>

      <OrderPageLinks settings={o} onSaved={onSaved} />
    </section>
  );
}

function StatusLine({ settings: o, noDevice }: { settings: OnlineOrdersSettings; noDevice: boolean }) {
  let tone: "ok" | "warn" | "off";
  let text: string;
  if (!o.enabled) {
    tone = "off";
    text = "Desactivado: la página de pedidos muestra la carta, pero no se puede pedir.";
  } else if (o.accepting) {
    tone = "ok";
    text = "Abierto: los clientes pueden pedir ahora.";
  } else {
    tone = "warn";
    text = `Ahora no se aceptan pedidos. Los clientes ven: «${o.reason ?? "Cerrado"}»`;
  }
  return (
    <div className={`status-line ${tone}`} role="status" aria-live="polite" data-testid="orders-status">
      <span className="status-dot" aria-hidden="true" />
      <div>
        <p>{text}</p>
        {o.enabled && !o.accepting && !o.paused && noDevice && (
          <p className="small">
            Ningún TPV del restaurante está conectado. Los pedidos se imprimen en el TPV, así que sin él no se
            aceptan: enciéndelo y comprueba que tiene internet.
          </p>
        )}
      </div>
    </div>
  );
}

function OrderPageLinks({ settings: o, onSaved }: { settings: OnlineOrdersSettings; onSaved: (s: Settings) => void }) {
  const [slug, setSlug] = useState(o.slug);
  const [slugError, setSlugError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const base = o.pageUrl.slice(0, o.pageUrl.length - o.slug.length);
  const origin = new URL(o.pageUrl, window.location.href).origin;
  const cleanSlug = slug.trim().toLowerCase();
  const slugValid = SLUG_PATTERN.test(cleanSlug) && !cleanSlug.includes("--");
  const autoHeight = `<script>
window.addEventListener("message", function (e) {
  if (e.origin !== "${origin}" || !e.data || e.data.type !== "tpv-pedidos:height") return;
  document.querySelectorAll("iframe").forEach(function (f) {
    if (f.contentWindow === e.source) f.style.height = e.data.height + "px";
  });
});
</script>`;

  useEffect(() => setSlug(o.slug), [o.slug]);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(o.pageUrl, { margin: 2, width: 720, errorCorrectionLevel: "M" }).then(
      (url) => !cancelled && setQr(url),
      () => !cancelled && setQr(null),
    );
    return () => {
      cancelled = true;
    };
  }, [o.pageUrl]);

  useEffect(() => {
    if (!printing) return;
    const done = () => {
      document.body.classList.remove("print-qr-poster");
      setPrinting(false);
    };
    document.body.classList.add("print-qr-poster");
    window.addEventListener("afterprint", done);
    // Espera a que el cartel esté pintado
    const timer = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("afterprint", done);
      document.body.classList.remove("print-qr-poster");
    };
  }, [printing]);

  async function saveSlug(e: FormEvent) {
    e.preventDefault();
    setSlugError(null);
    if (!slugValid) {
      setSlugError("Solo minúsculas sin tildes, números y guiones (de 3 a 40 caracteres, sin empezar ni acabar en guion)");
      return;
    }
    if (
      !window.confirm(
        `¿Cambiar la dirección a ${base}${cleanSlug}?\n\nLa dirección antigua, los códigos QR impresos y el código que hayas pegado en tu web dejarán de funcionar.`,
      )
    )
      return;
    setBusy(true);
    try {
      const next = await api.saveOrderSlug(cleanSlug);
      onSaved(next);
      toast("Dirección cambiada. Actualiza el QR y el código de tu web.");
    } catch (err) {
      setSlugError((err as Error).message);
    }
    setBusy(false);
  }

  return (
    <>
      <div className="sub-panel">
        <h3>Tu página de pedidos</h3>
        <p className="small muted">Compártela en redes sociales, Google Maps o WhatsApp.</p>
        <div className="copy-field">
          <a href={o.pageUrl} target="_blank" rel="noopener" className="page-url" data-testid="page-url">
            {o.pageUrl}
          </a>
          <button type="button" className="btn small" onClick={() => copyText(o.pageUrl, "Dirección copiada")}>
            Copiar dirección
          </button>
        </div>
        <form className="slug-form" onSubmit={saveSlug} aria-label="Cambiar la dirección de la página">
          <label>
            Nueva dirección
            <div className="slug-input">
              <span className="slug-prefix" aria-hidden="true">
                {base.replace(/^https?:\/\//, "")}
              </span>
              <input
                value={slug}
                onChange={(e) => {
                  setSlug(e.target.value);
                  setSlugError(null);
                }}
                maxLength={40}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                aria-invalid={!!slugError || (!!cleanSlug && !slugValid)}
                aria-describedby="slug-hint"
              />
            </div>
            <span className="hint" id="slug-hint">
              Minúsculas, números y guiones; de 3 a 40 caracteres. Por ejemplo: bar-pepe-madrid.
            </span>
          </label>
          <button className="btn small" disabled={busy || cleanSlug === o.slug || !cleanSlug}>
            {busy ? "Guardando…" : "Cambiar dirección"}
          </button>
        </form>
        {slugError && (
          <p className="error small" role="alert">
            {slugError}
          </p>
        )}
      </div>

      <div className="sub-panel embed-qr">
        <div className="embed-box">
          <h3>Ponerla en tu web</h3>
          <p className="small muted">
            Copia este código y pégalo en tu web donde quieras que aparezca la carta: en WordPress, con un bloque «HTML
            personalizado»; en Wix, con «Insertar código» → «Insertar HTML»; en otras webs, en un bloque de código
            HTML. El pago se abre a pantalla completa.
          </p>
          <label>
            Código para tu web
            <textarea
              readOnly
              value={o.embedCode}
              rows={4}
              className="code"
              onFocus={(e) => e.target.select()}
              data-testid="embed-code"
            />
          </label>
          <div className="row-actions start">
            <button type="button" className="btn small" onClick={() => copyText(o.embedCode, "Código copiado")}>
              Copiar código
            </button>
          </div>
          <details className="small">
            <summary>Opcional: que el recuadro se ajuste solo a la altura de la carta</summary>
            <p className="muted">Pega también esto, una sola vez, debajo del código anterior:</p>
            <textarea readOnly value={autoHeight} rows={7} className="code" onFocus={(e) => e.target.select()} />
            <div className="row-actions start">
              <button type="button" className="btn small" onClick={() => copyText(autoHeight, "Código copiado")}>
                Copiar
              </button>
            </div>
          </details>
        </div>
        <div className="qr-box">
          <h3>Código QR</h3>
          {qr ? (
            <img src={qr} alt={`Código QR de ${o.pageUrl}`} className="qr-preview" />
          ) : (
            <div className="qr-preview placeholder" />
          )}
          <p className="small muted">Para el escaparate, la barra o los folletos.</p>
          <div className="row-actions start">
            <a
              className={`btn small${qr ? "" : " disabled"}`}
              href={qr ?? undefined}
              download={`pedidos-online-${o.slug}.png`}
              aria-disabled={!qr}
            >
              Descargar PNG
            </a>
            <button type="button" className="btn small" disabled={!qr} onClick={() => setPrinting(true)}>
              Imprimir cartel
            </button>
          </div>
        </div>
      </div>

      {printing &&
        qr &&
        createPortal(
          <div className="qr-poster">
            <p className="qr-poster-title">Pide online y recoge en el local</p>
            <img src={qr} alt="" />
            <p className="qr-poster-url">{o.pageUrl.replace(/^https?:\/\//, "")}</p>
          </div>,
          document.body,
        )}
    </>
  );
}
