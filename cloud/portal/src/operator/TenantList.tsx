import { useMemo, useState } from "react";
import { api, CatalogModule, TenantSummary } from "./api";
import { formatLastSeen, moduleName } from "./format";
import { Link, useLoad } from "./ui";

type Filter = "all" | "active" | "suspended" | "warnings";

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "active", label: "Activos" },
  { id: "suspended", label: "Suspendidos" },
  { id: "warnings", label: "Con avisos" },
];

function normalize(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
}

/** Chips compactos con los servicios contratados y su uso. */
export function ServiceChips({ tenant, catalog }: { tenant: Pick<TenantSummary, "modules" | "usage">; catalog: CatalogModule[] | null }) {
  const codes = catalog?.map((m) => m.code) ?? Object.keys(tenant.modules);
  const chips = codes.flatMap((code): { code: string; text: string; over: boolean; title?: string }[] => {
    const s = tenant.modules[code];
    const used = code === "tpv" ? tenant.usage.tpv : code === "comandero" ? tenant.usage.comandero : null;
    const name = moduleName(code, catalog);
    if (!s?.active) {
      // Comanderos dados de alta sin el servicio: se marca para que se vea
      return used ? [{ code, text: `${name} 0 · ${used} en uso`, over: true }] : [];
    }
    if (used === null) return [{ code, text: name, over: false }];
    return [{ code, text: `${name} ${used}/${s.quantity} en uso`, over: used > s.quantity, title: `${used} en uso de ${s.quantity} contratados` }];
  });
  if (!chips.length) return <span className="muted small">Sin servicios</span>;
  return (
    <ul className="op-chips" aria-label="Servicios contratados">
      {chips.map((c) => (
        <li key={c.code} className={`op-chip${c.over ? " over" : ""}`} title={c.title}>
          {c.text}
        </li>
      ))}
    </ul>
  );
}

export function TenantList({ catalog }: { catalog: CatalogModule[] | null }) {
  const { data: tenants, error, loading, reload } = useLoad(api.tenants, []);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");

  const visible = useMemo(() => {
    const q = normalize(query.trim());
    return (tenants ?? []).filter((t) => {
      if (filter === "active" && !t.active) return false;
      if (filter === "suspended" && t.active) return false;
      if (filter === "warnings" && !t.warnings.length) return false;
      return !q || normalize(`${t.name} ${t.username}`).includes(q);
    });
  }, [tenants, query, filter]);

  const counts = useMemo(() => {
    const list = tenants ?? [];
    return {
      total: list.length,
      active: list.filter((t) => t.active).length,
      online: list.filter((t) => t.online).length,
      warnings: list.filter((t) => t.warnings.length).length,
    };
  }, [tenants]);

  return (
    <>
      <div className="page-header">
        <div>
          <h1>Restaurantes</h1>
          {tenants && (
            <p className="muted small op-subtitle">
              {counts.total} en total · {counts.active} activos · {counts.online} conectados ahora
              {counts.warnings > 0 && <span className="warn-text"> · {counts.warnings} con avisos</span>}
            </p>
          )}
        </div>
        <div className="page-actions">
          <Link to="/nuevo" className="btn primary">
            Nuevo restaurante
          </Link>
        </div>
      </div>

      <div className="op-toolbar">
        <input
          type="search"
          placeholder="Buscar por nombre o usuario"
          aria-label="Buscar restaurante"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="chips" role="group" aria-label="Filtrar">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className={`chip${filter === f.id ? " active" : ""}`}
              aria-pressed={filter === f.id}
              onClick={() => setFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="error-box" role="alert">
          {error}{" "}
          <button type="button" className="link-button" onClick={reload}>
            Reintentar
          </button>
        </div>
      )}
      {loading && !tenants && <p className="muted">Cargando restaurantes…</p>}

      {tenants && !visible.length && (
        <div className="panel op-empty">
          {tenants.length ? (
            <p className="muted">Ningún restaurante coincide con la búsqueda.</p>
          ) : (
            <p className="muted">Todavía no hay restaurantes. Da de alta el primero con «Nuevo restaurante».</p>
          )}
        </div>
      )}

      {visible.length > 0 && (
        <ul className="op-tenant-list">
          {visible.map((t) => (
            <li key={t.id}>
              <Link to={`/restaurantes/${t.id}`} className={`op-tenant-row${t.active ? "" : " suspended"}`}>
                <div className="op-tenant-name">
                  <strong>{t.name}</strong>
                  <span className="muted small">{t.username}</span>
                </div>
                <div className="op-tenant-state">
                  {t.active ? <span className="badge ok">Activo</span> : <span className="badge danger">Suspendido</span>}
                  <span className="op-seen small">
                    <span className={`dot ${t.online ? "online" : "offline"}`} aria-hidden="true" />
                    {t.online ? "Conectado" : t.lastSeenAt ? formatLastSeen(t.lastSeenAt) : "Sin TPV conectados"}
                  </span>
                </div>
                <div className="op-tenant-services">
                  <ServiceChips tenant={t} catalog={catalog} />
                </div>
                {t.warnings.length > 0 && (
                  <ul className="op-warnings small">
                    {t.warnings.map((w) => (
                      <li key={w}>{w}</li>
                    ))}
                  </ul>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
