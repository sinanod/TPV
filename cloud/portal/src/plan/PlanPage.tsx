import type { ModuleCode, Plan } from "../types";
import { usePlan } from "../lib/plan";
import { LoadState, PageHeader } from "../components/common";
import { formatDate } from "../lib/format";
import { getStoredTenant } from "../lib/api";

const USAGE_LABEL: Partial<Record<ModuleCode, (used: number, total: number) => string>> = {
  tpv: (used, total) => `${used} de ${total} TPV vinculados`,
  comandero: (used, total) => `${used} de ${total} móviles en uso`,
};

function requestLink(plan: Plan, subject: string) {
  if (!plan.contactEmail) return null;
  const tenant = getStoredTenant();
  const body = `Restaurante: ${tenant?.name ?? ""} (usuario ${tenant?.username ?? ""})\n\n`;
  return `mailto:${plan.contactEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function PlanPage() {
  const { plan, error } = usePlan();

  return (
    <>
      <PageHeader title="Mi plan" />
      <p className="muted small intro">
        Los servicios que tiene contratados el restaurante. Para añadir o quitar alguno, o cambiar cuántos TPV o
        comanderos necesitas, pídeselo a tu proveedor.
      </p>
      <LoadState error={error} loading={!plan} />
      {plan && (
        <div className="plan-grid">
          {plan.catalog.map((m) => {
            const state = plan.modules[m.code];
            const used = m.code === "tpv" || m.code === "comandero" ? plan.usage[m.code] : null;
            const full = used !== null && state.active && used >= state.quantity;
            const link = requestLink(
              plan,
              state.active ? `Ampliar ${m.name}` : `Quiero contratar ${m.name}`,
            );
            return (
              <section key={m.code} className={`panel plan-card${state.active ? " active" : ""}`}>
                <div className="plan-card-head">
                  <h2>{m.name}</h2>
                  <span className={`plan-status${state.active ? " on" : ""}`}>
                    {state.active ? "Contratado" : "No contratado"}
                  </span>
                </div>
                <p className="small">{m.description}</p>
                {state.active && used !== null && (
                  <div className="plan-usage">
                    <div className="plan-meter" aria-hidden>
                      <span style={{ width: `${Math.min(100, (used / Math.max(1, state.quantity)) * 100)}%` }} />
                    </div>
                    <span className={`small${full ? " warn-text" : " muted"}`}>
                      {USAGE_LABEL[m.code]!(used, state.quantity)}
                      {full && " · no quedan libres"}
                    </span>
                  </div>
                )}
                {state.active && state.since && (
                  <p className="muted small">Desde el {formatDate(state.since)}</p>
                )}
                {!m.base && (!state.active || full) && (
                  <p className="small plan-request">
                    {link ? (
                      <a href={link}>{state.active ? "Pedir más" : "Solicitar este servicio"}</a>
                    ) : (
                      <span className="muted">Pídeselo a tu proveedor.</span>
                    )}
                  </p>
                )}
                {m.base && full && link && (
                  <p className="small plan-request">
                    <a href={link}>Pedir más TPV</a>
                  </p>
                )}
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
