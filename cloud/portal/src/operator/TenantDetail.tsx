import { FormEvent, ReactNode, useEffect, useMemo, useState } from "react";
import { api, CatalogModule, Device, TenantDetail as Detail } from "./api";
import { AuditList } from "./AuditLog";
import { formatDate, formatDateTime, formatLastSeen, PLATFORM_NAMES } from "./format";
import { draftFromModules, draftToPlan, PlanDraft, PlanEditor, planErrors, planWarnings, samePlan } from "./PlanEditor";
import { ConfirmDialog, CredentialsBox, Credentials, Link, toast, useLoad } from "./ui";

type Props = {
  id: string;
  catalog: CatalogModule[] | null;
  catalogError: string | null;
  credentials: Credentials | null;
  onCredentials: (c: Credentials | null) => void;
};

type Dialog = { title: string; body: ReactNode; confirmLabel: string; danger?: boolean; run: () => Promise<unknown> };

export function TenantDetail({ id, catalog, catalogError, credentials, onCredentials }: Props) {
  const { data: tenant, setData, error, loading, reload } = useLoad(() => api.tenant(id), [id]);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(run: () => Promise<Detail>, done: string) {
    const updated = await run();
    setData(updated);
    toast(done);
  }

  if (error && !tenant) {
    return (
      <>
        <BackLink />
        <div className="error-box" role="alert">
          {error}{" "}
          <button type="button" className="link-button" onClick={reload}>
            Reintentar
          </button>
        </div>
      </>
    );
  }
  if (loading && !tenant) return <p className="muted">Cargando restaurante…</p>;
  if (!tenant) return null;

  function askSuspend() {
    if (!tenant) return;
    setDialog({
      title: `¿Suspender «${tenant.name}»?`,
      confirmLabel: "Suspender",
      danger: true,
      body: (
        <ul className="op-consequences">
          <li>No podrá entrar en el portal del restaurante.</li>
          <li>Sus TPV se desconectan de la nube al momento y dejan de sincronizar (carta, ventas, pedidos online).</li>
          <li>No se borra ningún dato: al reactivarlo vuelve a funcionar todo como estaba.</li>
        </ul>
      ),
      run: () => act(() => api.setActive(tenant.id, false), "Restaurante suspendido"),
    });
  }

  async function reactivate() {
    if (!tenant) return;
    setBusy(true);
    try {
      await act(() => api.setActive(tenant.id, true), "Restaurante reactivado");
    } catch (err) {
      toast((err as Error).message, true);
    } finally {
      setBusy(false);
    }
  }

  function askResetPassword() {
    if (!tenant) return;
    setDialog({
      title: "¿Generar una contraseña nueva?",
      confirmLabel: "Generar contraseña",
      body: (
        <ul className="op-consequences">
          <li>La contraseña actual del portal deja de funcionar inmediatamente.</li>
          <li>Los TPV ya vinculados siguen funcionando: no hace falta volver a vincularlos.</li>
          <li>La contraseña nueva solo se mostrará una vez.</li>
        </ul>
      ),
      run: async () => {
        const { password } = await api.resetPassword(tenant.id);
        onCredentials({
          title: "Contraseña nueva",
          rows: [
            ["Portal", `${window.location.origin}/`],
            ["Usuario", tenant.username],
            ["Contraseña", password],
          ],
        });
        // Para que el registro incluya el cambio
        api.tenant(tenant.id).then(setData, () => {});
        window.scrollTo(0, 0);
      },
    });
  }

  function askRevoke(device: Device) {
    if (!tenant) return;
    const hh = device.handhelds.length;
    setDialog({
      title: `¿Desvincular el TPV «${device.name}»?`,
      confirmLabel: "Desvincular",
      danger: true,
      body: (
        <ul className="op-consequences">
          <li>Deja de sincronizar con la nube al momento. Para volver a usarlo hay que vincularlo de nuevo.</li>
          <li>Libera una plaza de TPV del plan.</li>
          {hh > 0 && <li>{hh === 1 ? "Su comandero deja" : `Sus ${hh} comanderos dejan`} de contar en el uso.</li>}
        </ul>
      ),
      run: () => act(() => api.revokeDevice(tenant.id, device.id), "TPV desvinculado"),
    });
  }

  return (
    <>
      <BackLink />
      <header className="op-detail-header">
        <NameEditor tenant={tenant} onSaved={setData} />
        <div className="op-detail-meta">
          {tenant.active ? <span className="badge ok">Activo</span> : <span className="badge danger">Suspendido</span>}
          <span className="muted small">
            Usuario <code>{tenant.username}</code> · Alta el {formatDate(tenant.createdAt)}
          </span>
        </div>
        <div className="op-detail-actions">
          {tenant.active ? (
            <button type="button" className="btn danger" onClick={askSuspend}>
              Suspender
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={reactivate} disabled={busy}>
              {busy ? "Reactivando…" : "Reactivar"}
            </button>
          )}
          <button type="button" className="btn" onClick={askResetPassword}>
            Generar contraseña nueva
          </button>
        </div>
      </header>

      {credentials && <CredentialsBox {...credentials} onDone={() => onCredentials(null)} />}

      {!tenant.active && (
        <p className="notice danger">
          Restaurante suspendido: no puede entrar en el portal y sus TPV no sincronizan con la nube.
        </p>
      )}
      {tenant.warnings.length > 0 && (
        <div className="notice">
          <strong>Avisos</strong>
          <ul>
            {tenant.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="op-detail-grid">
        <div className="op-detail-main">
          <section className="panel">
            <div className="panel-header">
              <h2>Servicios contratados</h2>
            </div>
            {catalogError && <p className="error">{catalogError}</p>}
            {!catalog && !catalogError && <p className="muted">Cargando servicios…</p>}
            {catalog && <PlanForm tenant={tenant} catalog={catalog} onSaved={setData} />}
          </section>

          <section className="panel">
            <div className="panel-header">
              <h2>TPV vinculados</h2>
              <span className="muted small">
                {tenant.usage.tpv} de {tenant.modules.tpv?.quantity ?? 0} plazas en uso
              </span>
            </div>
            <DeviceList devices={tenant.devices} onRevoke={askRevoke} />
          </section>
        </div>

        <div className="op-detail-side">
          <section className="panel">
            <h2>Datos del restaurante</h2>
            <dl className="op-facts">
              <div>
                <dt>Nombre comercial</dt>
                <dd>{tenant.settings?.tradeName || <span className="muted">Sin configurar</span>}</dd>
              </div>
              <div>
                <dt>NIF</dt>
                <dd>{tenant.settings?.nif || <span className="muted">Sin configurar</span>}</dd>
              </div>
              <div>
                <dt>Dirección pública</dt>
                <dd>{tenant.slug ? <code>/r/{tenant.slug}</code> : <span className="muted">—</span>}</dd>
              </div>
              <div>
                <dt>Pedidos online</dt>
                <dd>{tenant.settings?.onlineOrdersEnabled ? "Activados por el restaurante" : "Desactivados"}</dd>
              </div>
              <div>
                <dt>Pago online</dt>
                <dd>{tenant.settings?.onlinePaymentsEnabled ? "Activado por el restaurante" : "Desactivado"}</dd>
              </div>
            </dl>
          </section>

          <section className="panel">
            <h2>Historial</h2>
            <AuditList entries={tenant.audit} catalog={catalog} />
          </section>
        </div>
      </div>

      {dialog && (
        <ConfirmDialog
          title={dialog.title}
          confirmLabel={dialog.confirmLabel}
          danger={dialog.danger}
          onConfirm={dialog.run}
          onClose={() => setDialog(null)}
        >
          {dialog.body}
        </ConfirmDialog>
      )}
    </>
  );
}

function BackLink() {
  return (
    <Link to="/" className="op-back small">
      ← Restaurantes
    </Link>
  );
}

function NameEditor({ tenant, onSaved }: { tenant: Detail; onSaved: (t: Detail) => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tenant.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    const value = name.trim();
    if (!value) return;
    if (value === tenant.name) {
      setEditing(false);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.rename(tenant.id, value));
      toast("Nombre cambiado");
      setEditing(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!editing) {
    return (
      <div className="op-name">
        <h1>{tenant.name}</h1>
        <button
          type="button"
          className="btn ghost small"
          onClick={() => {
            setName(tenant.name);
            setError(null);
            setEditing(true);
          }}
        >
          Cambiar nombre
        </button>
      </div>
    );
  }
  return (
    <form className="op-name-form" onSubmit={save}>
      <label className="op-name-label">
        Nombre del restaurante
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={120}
          autoFocus
          onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        />
      </label>
      <div className="op-name-actions">
        <button className="btn primary" disabled={busy || !name.trim()}>
          {busy ? "Guardando…" : "Guardar"}
        </button>
        <button type="button" className="btn ghost" onClick={() => setEditing(false)} disabled={busy}>
          Cancelar
        </button>
      </div>
      {error && (
        <p className="error small" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function PlanForm({ tenant, catalog, onSaved }: { tenant: Detail; catalog: CatalogModule[]; onSaved: (t: Detail) => void }) {
  // Por contenido: renombrar o suspender no debe descartar lo que se está editando
  const modulesKey = JSON.stringify(tenant.modules);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const initial = useMemo(() => draftFromModules(catalog, tenant.modules), [catalog, modulesKey]);
  const [draft, setDraft] = useState<PlanDraft>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string[] | null>(null);

  // Al guardar (o al cambiar algo desde otra acción) se parte del plan nuevo
  useEffect(() => setDraft(initial), [initial]);

  const plan = draftToPlan(catalog, draft);
  const dirty = !samePlan(plan, draftToPlan(catalog, initial));
  const errors = planErrors(catalog, draft);
  const warnings = planWarnings(catalog, draft, tenant.usage);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      onSaved(await api.setModules(tenant.id, plan));
      toast("Servicios guardados");
    } catch (err) {
      setError((err as Error).message);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || errors.length) return;
    if (warnings.length) setConfirming(warnings);
    else save().catch(() => {});
  }

  return (
    <form onSubmit={submit}>
      <PlanEditor catalog={catalog} value={draft} onChange={setDraft} usage={tenant.usage} disabled={busy} />
      {errors.length > 0 && (
        <ul className="op-form-errors small warn-text">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="op-form-actions">
        {dirty && <span className="small warn-text op-dirty">Cambios sin guardar</span>}
        <button type="button" className="btn ghost" disabled={!dirty || busy} onClick={() => setDraft(initial)}>
          Descartar
        </button>
        <button className="btn primary" disabled={!dirty || busy || errors.length > 0}>
          {busy ? "Guardando…" : "Guardar servicios"}
        </button>
      </div>
      {confirming && (
        <ConfirmDialog
          title="El plan queda por debajo del uso actual"
          confirmLabel="Guardar igualmente"
          danger
          onConfirm={save}
          onClose={() => setConfirming(null)}
        >
          <ul className="op-consequences">
            {confirming.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </ConfirmDialog>
      )}
    </form>
  );
}

function DeviceList({ devices, onRevoke }: { devices: Device[]; onRevoke: (d: Device) => void }) {
  const active = devices.filter((d) => !d.revokedAt);
  const revoked = devices.filter((d) => d.revokedAt);
  return (
    <>
      {!active.length && <p className="muted">No hay ningún TPV vinculado.</p>}
      {active.length > 0 && (
        <ul className="op-devices">
          {active.map((d) => (
            <li key={d.id} className="op-device">
              <div className="op-device-head">
                <div className="op-device-info">
                  <strong>{d.name}</strong>
                  <span className="op-seen small">
                    <span className={`dot ${d.online ? "online" : "offline"}`} aria-hidden="true" />
                    {d.online ? "Conectado" : `Última conexión: ${formatLastSeen(d.lastSeenAt)}`}
                  </span>
                  <span className="muted small">Vinculado el {formatDate(d.createdAt)}</span>
                </div>
                <button type="button" className="btn danger small" onClick={() => onRevoke(d)}>
                  Desvincular
                </button>
              </div>
              {d.handhelds.length > 0 && (
                <div className="op-handhelds">
                  <span className="small muted">Comanderos ({d.handhelds.length})</span>
                  <ul>
                    {d.handhelds.map((h) => (
                      <li key={h.id} className="small">
                        <span>{h.name}</span>
                        <span className="muted">
                          {PLATFORM_NAMES[h.platform.toLowerCase()] ?? h.platform} · {formatLastSeen(h.lastSeenAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {revoked.length > 0 && (
        <details className="op-revoked">
          <summary className="small muted">Desvinculados ({revoked.length})</summary>
          <ul>
            {revoked.map((d) => (
              <li key={d.id} className="small">
                <span>{d.name}</span>
                <span className="muted">Desvinculado el {formatDateTime(d.revokedAt)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
