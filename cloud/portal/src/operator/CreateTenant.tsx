import { FormEvent, useEffect, useState } from "react";
import { api, CatalogModule, CreatedTenant } from "./api";
import { draftToPlan, emptyDraft, PlanDraft, PlanEditor, planErrors } from "./PlanEditor";
import { Link, navigate } from "./ui";

const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;

/** Propuesta de usuario a partir del nombre: «Bar Pepe» → «bar-pepe». */
function suggestUsername(name: string) {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

type Props = { catalog: CatalogModule[] | null; catalogError: string | null; onCreated: (t: CreatedTenant) => void };

export function CreateTenant({ catalog, catalogError, onCreated }: Props) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [usernameTouched, setUsernameTouched] = useState(false);
  const [password, setPassword] = useState("");
  const [adminPin, setAdminPin] = useState("0000");
  const [demo, setDemo] = useState(false);
  const [draft, setDraft] = useState<PlanDraft | null>(catalog ? emptyDraft(catalog) : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (catalog && !draft) setDraft(emptyDraft(catalog));
  }, [catalog, draft]);

  const usernameValid = USERNAME_RE.test(username);
  const passwordValid = !password || password.length >= 10;
  const pinValid = /^\d{4,6}$/.test(adminPin);
  const errors = catalog && draft ? planErrors(catalog, draft) : [];

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!catalog || !draft) return;
    if (!usernameValid || !passwordValid || !pinValid || errors.length) {
      setError("Revisa los campos marcados.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createTenant({
        name: name.trim(),
        username,
        password: password || undefined,
        adminPin,
        demo,
        plan: draftToPlan(catalog, draft),
      });
      onCreated(created);
      navigate(`/restaurantes/${created.id}`, true);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-header">
        <div>
          <Link to="/" className="op-back small">
            ← Restaurantes
          </Link>
          <h1>Nuevo restaurante</h1>
        </div>
      </div>

      <form className="op-create" onSubmit={submit} noValidate>
        <section className="panel">
          <h2>Cuenta del portal</h2>
          <div className="form-grid">
            <label className="span-2">
              Nombre del restaurante
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!usernameTouched) setUsername(suggestUsername(e.target.value));
                }}
                maxLength={120}
                required
                autoFocus
              />
            </label>
            <label>
              Usuario
              <input
                value={username}
                onChange={(e) => {
                  setUsernameTouched(true);
                  setUsername(e.target.value.toLowerCase().replace(/\s/g, ""));
                }}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={!!username && !usernameValid}
                required
              />
              <span className={`hint${username && !usernameValid ? " warn-text" : ""}`}>
                3-40 caracteres: minúsculas, números, punto, guion o guion bajo.
              </span>
            </label>
            <label>
              Contraseña (opcional)
              <input
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Se genera automáticamente"
                aria-invalid={!passwordValid}
              />
              <span className={`hint${passwordValid ? "" : " warn-text"}`}>
                Vacía para generar una segura. Si la escribes, mínimo 10 caracteres.
              </span>
            </label>
            <label>
              PIN de encargado
              <input
                value={adminPin}
                onChange={(e) => setAdminPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric"
                autoComplete="off"
                aria-invalid={!pinValid}
                required
              />
              <span className={`hint${pinValid ? "" : " warn-text"}`}>4 a 6 dígitos. Para entrar en el TPV como encargado.</span>
            </label>
            <label className="checkbox op-demo">
              <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
              <span>
                Cargar datos de ejemplo
                <span className="hint block">Carta, mesas, impresoras y camareros de muestra para probar.</span>
              </span>
            </label>
          </div>
        </section>

        <section className="panel">
          <h2>Servicios contratados</h2>
          {catalogError && <p className="error">{catalogError}</p>}
          {!catalog && !catalogError && <p className="muted">Cargando servicios…</p>}
          {catalog && draft && <PlanEditor catalog={catalog} value={draft} onChange={setDraft} disabled={busy} />}
          {errors.length > 0 && (
            <ul className="op-form-errors small warn-text">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </section>

        {error && (
          <div className="error-box" role="alert">
            {error}
          </div>
        )}
        <div className="op-form-actions">
          <Link to="/" className="btn ghost">
            Cancelar
          </Link>
          <button className="btn primary" disabled={busy || !catalog || !name.trim()}>
            {busy ? "Creando…" : "Crear restaurante"}
          </button>
        </div>
      </form>
    </>
  );
}
