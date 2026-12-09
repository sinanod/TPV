import type { CatalogModule, ModuleCode, Plan, TenantModules, Usage } from "./api";

// Editor del plan: una tarjeta por servicio del catálogo. El TPV es la base y
// siempre está contratado (mínimo 1); el resto se activan con un interruptor.

export type PlanDraft = Record<string, { on: boolean; qty: string }>;

export function emptyDraft(catalog: CatalogModule[]): PlanDraft {
  return Object.fromEntries(catalog.map((m) => [m.code, { on: m.base, qty: "1" }]));
}

export function draftFromModules(catalog: CatalogModule[], modules: TenantModules): PlanDraft {
  return Object.fromEntries(
    catalog.map((m) => {
      const s = modules[m.code];
      const on = m.base || !!s?.active;
      return [m.code, { on, qty: String(on && s?.quantity ? s.quantity : 1) }];
    }),
  );
}

function qtyOf(m: CatalogModule, d: PlanDraft) {
  const entry = d[m.code];
  if (!entry || !(entry.on || m.base)) return 0;
  if (m.unit === null) return 1;
  const n = Number(entry.qty);
  return Number.isInteger(n) ? n : NaN;
}

/** Plan completo para el API: los servicios no contratados van a 0. */
export function draftToPlan(catalog: CatalogModule[], d: PlanDraft): Plan {
  return Object.fromEntries(catalog.map((m) => [m.code, qtyOf(m, d)])) as Plan;
}

/** Errores que impiden guardar (cantidades vacías o fuera de rango). */
export function planErrors(catalog: CatalogModule[], d: PlanDraft): string[] {
  const errors: string[] = [];
  for (const m of catalog) {
    if (m.unit === null || !(d[m.code]?.on || m.base)) continue;
    const q = qtyOf(m, d);
    if (!Number.isInteger(q) || q < 1 || q > m.maxQuantity) {
      errors.push(`${m.name}: indica una cantidad entre 1 y ${m.maxQuantity}.`);
    }
  }
  return errors;
}

function usageOf(code: string, usage: Usage | undefined) {
  if (!usage) return null;
  if (code === "tpv") return usage.tpv;
  if (code === "comandero") return usage.comandero;
  return null;
}

/** Avisos por dejar el plan por debajo de lo que el restaurante ya usa. */
export function usageWarning(m: CatalogModule, d: PlanDraft, usage: Usage | undefined): string | null {
  const used = usageOf(m.code, usage);
  if (!used) return null;
  const q = qtyOf(m, d);
  if (!Number.isInteger(q) || q >= used) return null;
  if (m.code === "tpv") {
    return `Hay ${used} TPV vinculados: seguirán funcionando, pero no se podrá vincular ninguno más hasta desvincular ${
      used - q === 1 ? "uno" : `${used - q}`
    }.`;
  }
  if (m.code === "comandero") {
    if (q === 0) return `Hay ${used} comanderos dados de alta: dejarán de poder entrar.`;
    return `Hay ${used} comanderos dados de alta: ${used - q === 1 ? "el que sobre no podrá" : `los ${used - q} que sobren no podrán`} entrar.`;
  }
  return null;
}

export function planWarnings(catalog: CatalogModule[], d: PlanDraft, usage: Usage | undefined) {
  return catalog.map((m) => usageWarning(m, d, usage)).filter((w): w is string => !!w);
}

export function samePlan(a: Plan, b: Plan) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<ModuleCode>;
  return [...keys].every((k) => (a[k] ?? 0) === (b[k] ?? 0));
}

type Props = {
  catalog: CatalogModule[];
  value: PlanDraft;
  onChange: (d: PlanDraft) => void;
  usage?: Usage;
  disabled?: boolean;
};

export function PlanEditor({ catalog, value, onChange, usage, disabled }: Props) {
  function set(code: string, patch: Partial<{ on: boolean; qty: string }>) {
    onChange({ ...value, [code]: { ...value[code], ...patch } });
  }

  return (
    <div className="op-plan">
      {catalog.map((m) => {
        const entry = value[m.code] ?? { on: m.base, qty: "1" };
        const on = m.base || entry.on;
        const used = usageOf(m.code, usage);
        const warning = usageWarning(m, value, usage);
        const q = Number(entry.qty);
        const qtyId = `op-qty-${m.code}`;
        return (
          <div key={m.code} className={`op-module${on ? " on" : ""}${warning ? " warn" : ""}`}>
            <div className="op-module-head">
              <div className="op-module-title">
                <strong>{m.name}</strong>
                {m.base && <span className="badge info">Base</span>}
              </div>
              {m.base ? (
                <span className="small muted">Siempre incluido</span>
              ) : (
                <label className="op-toggle">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={on}
                    disabled={disabled}
                    onChange={(e) => set(m.code, { on: e.target.checked })}
                  />
                  <span className="op-toggle-track" aria-hidden="true" />
                  <span>{on ? "Contratado" : "No contratado"}</span>
                </label>
              )}
            </div>
            <p className="op-module-desc small muted">{m.description}</p>
            {m.unit !== null && on && (
              <div className="op-qty-row">
                <label htmlFor={qtyId} className="op-qty-label">
                  Cantidad <span className="muted">({m.unit})</span>
                </label>
                <div className="op-stepper">
                  <button
                    type="button"
                    className="btn small"
                    aria-label={`Quitar uno de ${m.name}`}
                    disabled={disabled || !(q > 1)}
                    onClick={() => set(m.code, { qty: String(Math.max(1, (Number.isFinite(q) ? q : 1) - 1)) })}
                  >
                    −
                  </button>
                  <input
                    id={qtyId}
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={m.maxQuantity}
                    step={1}
                    value={entry.qty}
                    disabled={disabled}
                    onChange={(e) => set(m.code, { qty: e.target.value })}
                  />
                  <button
                    type="button"
                    className="btn small"
                    aria-label={`Añadir uno de ${m.name}`}
                    disabled={disabled || q >= m.maxQuantity}
                    onClick={() => set(m.code, { qty: String(Math.min(m.maxQuantity, (Number.isFinite(q) ? q : 0) + 1)) })}
                  >
                    +
                  </button>
                </div>
                {used !== null && (
                  <span className={`op-usage small${warning ? " warn-text" : " muted"}`}>En uso: {used}</span>
                )}
              </div>
            )}
            {warning && (
              <p className="op-inline-warn small" role="alert">
                {warning}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
