import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/notify";
import type { Handheld, HandheldsResponse } from "../types";

const PLATFORM: Record<Handheld["platform"], string> = { android: "Android", ios: "iPhone/iPad", web: "Navegador" };

function lastSeen(iso: string) {
  const d = new Date(iso);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? `hoy ${d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`
    : d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
}

function summary(data: HandheldsResponse) {
  const a = data.allowance;
  switch (a.mode) {
    case "trial":
      return `TPV sin vincular a la nube: ${a.limit} comandero de prueba.`;
    case "not-contracted":
      return "El servicio Comandero no está contratado: los móviles no pueden entrar. Puedes solicitarlo desde el portal («Mi plan»).";
    case "unlimited":
      return `${data.inUse} comanderos en uso.`;
    case "contracted":
      return a.limit === a.contracted
        ? `${data.inUse} de ${a.contracted} comanderos contratados en uso.`
        : `${data.inUse} de ${a.limit} en uso en este TPV (${a.contracted} contratados; el resto los usan otros TPV del local).`;
  }
}

/** Solo para el encargado: qué móviles entran como comandero y liberar licencias. */
export function HandheldsPanel({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<HandheldsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.handhelds().then(setData).catch((e) => setError(e.message));
  }, []);

  async function run(action: () => Promise<HandheldsResponse>, done: string) {
    try {
      setData(await action());
      notify("success", done);
    } catch (e) {
      notify("error", e instanceof Error ? e.message : "No se pudo hacer");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal handhelds-panel" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>Comanderos</h2>
          <button className="link" onClick={onClose}>
            Cerrar
          </button>
        </div>
        {error && <p className="error">{error}</p>}
        {data && <p className="hint">{summary(data)}</p>}
        {data?.handhelds.length === 0 && (
          <p className="hint">Todavía no ha entrado ningún móvil. Aparecerán aquí cuando un camarero entre con su PIN.</p>
        )}
        <ul className="ticket-list">
          {data?.handhelds.map((h) => (
            <li key={h.id} className={h.active ? "" : "handheld-off"}>
              <div className="ticket-row">
                <span>
                  <strong>{h.name}</strong> · {PLATFORM[h.platform]} · última vez {lastSeen(h.lastSeenAt)}
                </span>
                <span className={`badge ${h.licensed ? "badge-ready" : h.active ? "badge-cancelled" : ""}`}>
                  {h.licensed ? "Con licencia" : h.active ? "Sin licencia" : "Desactivado"}
                </span>
              </div>
              <div className="ticket-actions">
                {h.active ? (
                  <button
                    className="link"
                    onClick={() => {
                      if (confirm(`¿Desactivar «${h.name}»? Deja de poder entrar y su licencia queda libre.`)) {
                        void run(() => api.revokeHandheld(h.id), `${h.name} desactivado`);
                      }
                    }}
                  >
                    Desactivar
                  </button>
                ) : (
                  <>
                    <button className="link" onClick={() => run(() => api.reactivateHandheld(h.id), `${h.name} activado`)}>
                      Volver a activar
                    </button>
                    <button className="link" onClick={() => run(() => api.deleteHandheld(h.id), `${h.name} borrado`)}>
                      Borrar
                    </button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
