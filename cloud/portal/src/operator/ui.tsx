import { MouseEvent, ReactNode, useEffect, useRef, useState } from "react";

// Piezas comunes del panel del operador: navegación, confirmaciones, avisos y
// la caja de credenciales que solo se enseñan una vez.

export const BASE = "/operador";

export function navigate(path: string, replace = false) {
  const url = path.startsWith(BASE) ? path : `${BASE}${path}`;
  if (url === window.location.pathname) return;
  if (replace) window.history.replaceState(null, "", url);
  else window.history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

/** Enlace interno: navega sin recargar, pero deja abrir en otra pestaña. */
export function Link({ to, className, children, ...rest }: { to: string; className?: string; children: ReactNode; "aria-current"?: "page" }) {
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(to);
  }
  return (
    <a href={`${BASE}${to}`} className={className} onClick={onClick} {...rest}>
      {children}
    </a>
  );
}

// --- Avisos breves ---------------------------------------------------------

type Toast = { id: number; text: string; error: boolean };
let pushToast: (t: Omit<Toast, "id">) => void = () => {};

export function toast(text: string, error = false) {
  pushToast({ text, error });
}

export function Toaster() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  useEffect(() => {
    let next = 1;
    pushToast = (t) => {
      const id = next++;
      setToasts((list) => [...list.slice(-2), { ...t, id }]);
      setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), t.error ? 7000 : 4000);
    };
    return () => {
      pushToast = () => {};
    };
  }, []);
  return (
    <div className="toaster" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast${t.error ? " error" : ""}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

// --- Confirmación ----------------------------------------------------------

type ConfirmProps = {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
};

/** Diálogo de confirmación: muestra el error en el propio diálogo si la acción falla. */
export function ConfirmDialog({ title, children, confirmLabel, danger, onConfirm, onClose }: ConfirmProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="modal op-confirm" role="alertdialog" aria-modal="true" aria-labelledby="op-confirm-title">
        <h2 id="op-confirm-title">{title}</h2>
        <div className="op-confirm-body">{children}</div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button ref={cancelRef} type="button" className="btn ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button type="button" className={`btn ${danger ? "danger" : "primary"}`} onClick={confirm} disabled={busy}>
            {busy ? "Un momento…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// --- Credenciales ----------------------------------------------------------

export type Credentials = { title: string; rows: [string, string][]; note?: string };

/** Credenciales que el servidor no vuelve a dar: hay que copiarlas ahora. */
export function CredentialsBox({ title, rows, note, onDone }: Credentials & { onDone: () => void }) {
  const textRef = useRef<HTMLDListElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const plain = rows.map(([k, v]) => `${k}: ${v}`).join("\n");

  function selectText() {
    const el = textRef.current;
    const sel = window.getSelection();
    if (!el || !sel) return false;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  async function copy() {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(plain);
        setStatus("Copiado al portapapeles.");
        return;
      } catch {
        // Sigue con el método antiguo
      }
    }
    // En http sin TLS no hay portapapeles moderno: se copia la selección
    const area = document.createElement("textarea");
    area.value = plain;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    area.remove();
    if (ok) {
      setStatus("Copiado al portapapeles.");
    } else {
      selectText();
      setStatus("No se ha podido copiar automáticamente: el texto está seleccionado, cópialo a mano.");
    }
  }

  return (
    <section className="op-credentials" aria-labelledby="op-cred-title">
      <h2 id="op-cred-title">{title}</h2>
      <p className="op-credentials-warning">
        Cópialas ahora y entrégaselas al restaurante: <strong>no se volverán a mostrar</strong>.
      </p>
      <dl ref={textRef} className="op-credentials-list">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>
              <code>{v}</code>
            </dd>
          </div>
        ))}
      </dl>
      {note && <p className="small op-credentials-note">{note}</p>}
      {status && (
        <p className="small" role="status">
          {status}
        </p>
      )}
      <div className="op-credentials-actions">
        <button type="button" className="btn primary" onClick={copy}>
          Copiar credenciales
        </button>
        <button type="button" className="btn ghost" onClick={onDone}>
          Ya las he guardado
        </button>
      </div>
    </section>
  );
}

/** Valor con carga, error y recarga. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;

  async function reload() {
    setLoading(true);
    setError(null);
    try {
      setData(await loadRef.current());
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    loadRef.current().then(
      (d) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      },
      (err: Error) => {
        if (!cancelled) {
          setError(err.message);
          setLoading(false);
        }
      },
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, setData, error, loading, reload };
}
