import { useMemo, useState } from "react";
import { api, AuditEntry, CatalogModule } from "./api";
import { auditSentence, formatDateTime } from "./format";
import { Link, useLoad } from "./ui";

const ACTION_KIND: Record<string, string> = {
  "tenant.create": "create",
  "tenant.enable": "ok",
  "tenant.disable": "danger",
  "tenant.rename": "info",
  "tenant.reset-password": "warn",
  "device.revoke": "warn",
  "modules.update": "info",
};

export function AuditList({
  entries,
  catalog,
  showTenant,
}: {
  entries: AuditEntry[];
  catalog: CatalogModule[] | null;
  showTenant?: boolean;
}) {
  if (!entries.length) return <p className="muted">No hay cambios registrados.</p>;
  return (
    <ol className="op-audit">
      {entries.map((e) => (
        <li key={e.id} className={`op-audit-item kind-${ACTION_KIND[e.action] ?? "info"}`}>
          {showTenant && (
            <div className="op-audit-tenant">
              {e.tenant ? <Link to={`/restaurantes/${e.tenant.id}`}>{e.tenant.name}</Link> : <span className="muted">Restaurante eliminado</span>}
            </div>
          )}
          <p className="op-audit-text">{auditSentence(e, catalog)}</p>
          <p className="op-audit-meta small muted">
            <time dateTime={e.at}>{formatDateTime(e.at)}</time>
            {e.operator && <> · {e.operator}</>}
          </p>
        </li>
      ))}
    </ol>
  );
}

export function AuditLog({ catalog }: { catalog: CatalogModule[] | null }) {
  const { data, error, loading, reload } = useLoad(api.audit, []);
  const [query, setQuery] = useState("");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !data) return data ?? [];
    return data.filter((e) =>
      `${e.tenant?.name ?? ""} ${e.operator ?? ""} ${auditSentence(e, catalog)}`.toLowerCase().includes(q),
    );
  }, [data, query, catalog]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Registro</h1>
          <p className="muted small op-subtitle">Últimos 200 cambios hechos desde el panel del operador.</p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn ghost" onClick={reload} disabled={loading}>
            {loading ? "Actualizando…" : "Actualizar"}
          </button>
        </div>
      </div>
      <div className="op-toolbar">
        <input
          type="search"
          placeholder="Filtrar por restaurante, operador o cambio"
          aria-label="Filtrar el registro"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      {loading && !data && <p className="muted">Cargando registro…</p>}
      {data && (
        <section className="panel">
          <AuditList entries={visible} catalog={catalog} showTenant />
        </section>
      )}
    </>
  );
}
