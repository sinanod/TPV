import React from "react";
import ReactDOM from "react-dom/client";
import type { PublicRoute } from "./public/PublicApp";

/** Páginas de clientes (sin login): se sirven sin cargar el portal de administración. */
function publicRoute(path: string, search: string): PublicRoute | null {
  const m = path.match(/^\/(m|pago-demo|r|pedido)\/([^/]+)\/?$/);
  if (!m) return null;
  let id: string;
  try {
    id = decodeURIComponent(m[2]);
  } catch {
    return null;
  }
  switch (m[1]) {
    case "m":
      return { page: "table", token: id };
    case "pago-demo":
      return { page: "demo", paymentId: id };
    case "r":
      return { page: "menu", slug: id, embed: new URLSearchParams(search).get("embed") === "1" };
    default:
      return { page: "order", token: id };
  }
}

/** Panel del operador de la plataforma: /operador y sus subrutas. */
function isOperatorPath(path: string) {
  return path === "/operador" || path.startsWith("/operador/");
}

const root = ReactDOM.createRoot(document.getElementById("root")!);
const route = publicRoute(window.location.pathname, window.location.search);

if (isOperatorPath(window.location.pathname)) {
  import("./operator/OperatorApp").then(({ default: OperatorApp }) =>
    root.render(
      <React.StrictMode>
        <OperatorApp />
      </React.StrictMode>,
    ),
  );
} else if (route) {
  import("./public/PublicApp").then(({ PublicApp }) =>
    root.render(
      <React.StrictMode>
        <PublicApp route={route} />
      </React.StrictMode>,
    ),
  );
} else {
  import("./App").then(({ default: App }) =>
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    ),
  );
}
