import { useEffect, useState } from "react";
import { api, CatalogModule, clearSession, CreatedTenant, getStoredOperator, onUnauthorized, Operator } from "./api";
import { Login } from "./Login";
import { TenantList } from "./TenantList";
import { CreateTenant } from "./CreateTenant";
import { TenantDetail } from "./TenantDetail";
import { AuditLog } from "./AuditLog";
import { BASE, Credentials, Link, navigate, Toaster } from "./ui";
import "../styles.css";
import "./operator.css";

// Panel del operador de la plataforma (/operador): alta de restaurantes,
// servicios contratados, suspensión y registro de cambios.

type Route = { page: "list" } | { page: "new" } | { page: "tenant"; id: string } | { page: "audit" };

function parseRoute(pathname: string): Route {
  const rest = pathname.slice(BASE.length).replace(/\/+$/, "");
  if (rest === "/nuevo") return { page: "new" };
  if (rest === "/registro") return { page: "audit" };
  const m = rest.match(/^\/restaurantes\/([^/]+)$/);
  if (m) {
    try {
      return { page: "tenant", id: decodeURIComponent(m[1]) };
    } catch {
      return { page: "list" };
    }
  }
  return { page: "list" };
}

function useRoute() {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));
  useEffect(() => {
    const onPop = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  return route;
}

function createdCredentials(t: CreatedTenant): Credentials {
  return {
    title: `Restaurante «${t.name}» creado`,
    rows: [
      ["Portal", `${window.location.origin}/`],
      ["Usuario", t.username],
      ["Contraseña", t.password],
      ["PIN de encargado", t.adminPin],
    ],
    note: "Con el usuario y la contraseña se entra en el portal y se vincula el TPV. El PIN de encargado es para entrar en el TPV.",
  };
}

export default function OperatorApp() {
  const [operator, setOperator] = useState<Operator | null>(getStoredOperator);
  const [notice, setNotice] = useState<string | null>(null);
  const [catalog, setCatalog] = useState<CatalogModule[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  // Credenciales recién generadas: solo en memoria, se muestran una vez
  const [credentials, setCredentials] = useState<{ tenantId: string; value: Credentials } | null>(null);
  const route = useRoute();

  useEffect(() => {
    document.documentElement.lang = "es";
    document.title = "Panel del operador";
    onUnauthorized(() => {
      setOperator(null);
      setCatalog(null);
      setCredentials(null);
      setNotice("La sesión ha caducado. Vuelve a entrar.");
    });
    if (getStoredOperator()) api.me().then(setOperator, () => {});
  }, []);

  const loggedIn = !!operator;
  useEffect(() => {
    if (!loggedIn) return;
    setCatalogError(null);
    api.catalog().then(setCatalog, (err: Error) => setCatalogError(`No se han podido cargar los servicios: ${err.message}`));
  }, [loggedIn]);

  // Las credenciales no deben quedarse a la vista al cambiar de restaurante
  useEffect(() => {
    if (credentials && !(route.page === "tenant" && route.id === credentials.tenantId)) setCredentials(null);
  }, [route, credentials]);

  function logout() {
    clearSession();
    setNotice(null);
    setCredentials(null);
    setOperator(null);
    navigate("/", true);
  }

  if (!operator) {
    return (
      <>
        <Login
          notice={notice}
          onLogin={(op) => {
            setNotice(null);
            setOperator(op);
          }}
        />
        <Toaster />
      </>
    );
  }

  let page: JSX.Element;
  switch (route.page) {
    case "new":
      page = (
        <CreateTenant
          catalog={catalog}
          catalogError={catalogError}
          onCreated={(t) => setCredentials({ tenantId: t.id, value: createdCredentials(t) })}
        />
      );
      break;
    case "tenant":
      page = (
        <TenantDetail
          key={route.id}
          id={route.id}
          catalog={catalog}
          catalogError={catalogError}
          credentials={credentials?.tenantId === route.id ? credentials.value : null}
          onCredentials={(c) => setCredentials(c ? { tenantId: route.id, value: c } : null)}
        />
      );
      break;
    case "audit":
      page = <AuditLog catalog={catalog} />;
      break;
    default:
      page = <TenantList catalog={catalog} />;
  }

  const section = route.page === "audit" ? "audit" : "tenants";
  return (
    <>
      <header className="op-header">
        <div className="op-header-bar">
          <div className="op-brand">
            <strong>Panel del operador</strong>
            <span className="muted small op-operator-name">{operator.name}</span>
          </div>
          <button type="button" className="btn ghost" onClick={logout}>
            Salir
          </button>
        </div>
        <nav className="op-nav" aria-label="Secciones">
          <Link to="/" className={section === "tenants" ? "active" : undefined} aria-current={section === "tenants" ? "page" : undefined}>
            Restaurantes
          </Link>
          <Link to="/registro" className={section === "audit" ? "active" : undefined} aria-current={section === "audit" ? "page" : undefined}>
            Registro
          </Link>
        </nav>
      </header>
      <main className="app-main op-main">{page}</main>
      <Toaster />
    </>
  );
}
