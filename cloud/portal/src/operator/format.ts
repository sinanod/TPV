import type { AuditEntry, CatalogModule } from "./api";

// Formatos para el panel del operador (convenciones de España).

const dateTime = new Intl.DateTimeFormat("es-ES", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const dateOnly = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", year: "numeric" });

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : dateTime.format(d);
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : dateOnly.format(d);
}

/** «hace 5 min», «hace 3 h», «ayer a las 14:05» o la fecha. */
export function formatLastSeen(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "Nunca";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  const mins = Math.round((now - d.getTime()) / 60000);
  if (mins < 1) return "Ahora mismo";
  if (mins < 60) return `Hace ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `Hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days === 1) return `Ayer, ${d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`;
  if (days < 7) return `Hace ${days} días`;
  return formatDate(iso);
}

export const PLATFORM_NAMES: Record<string, string> = { android: "Android", ios: "iPhone", iphone: "iPhone" };

/** Nombres por si el catálogo aún no ha llegado (el registro se puede abrir directamente). */
const FALLBACK_NAMES: Record<string, string> = {
  tpv: "TPV",
  comandero: "Comandero",
  pedidos_online: "Pedidos online",
  pago_mesa: "Pago en mesa con QR",
};

export function moduleName(code: string, catalog: CatalogModule[] | null) {
  return catalog?.find((m) => m.code === code)?.name ?? FALLBACK_NAMES[code] ?? code;
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

/** «3 terminales», «1 dispositivo»… para los servicios con unidades. */
function quantityText(code: string, n: number) {
  if (code === "tpv") return plural(n, "terminal", "terminales");
  if (code === "comandero") return plural(n, "dispositivo", "dispositivos");
  return String(n);
}

function hasUnits(code: string) {
  return code === "tpv" || code === "comandero";
}

function planText(plan: unknown, catalog: CatalogModule[] | null) {
  if (!plan || typeof plan !== "object") return "";
  return Object.entries(plan as Record<string, number>)
    .filter(([, q]) => q > 0)
    .map(([code, q]) => (hasUnits(code) ? `${moduleName(code, catalog)} (${quantityText(code, q)})` : moduleName(code, catalog)))
    .join(", ");
}

type Change = { module: string; from: number; to: number };

function changeText({ module, from, to }: Change, catalog: CatalogModule[] | null) {
  const name = moduleName(module, catalog);
  if (from === 0) return hasUnits(module) ? `alta de ${name} (${quantityText(module, to)})` : `alta de ${name}`;
  if (to === 0) return `baja de ${name}`;
  return `${name} de ${from} a ${quantityText(module, to)}`;
}

/** Frase legible para una entrada del registro del operador. */
export function auditSentence(entry: AuditEntry, catalog: CatalogModule[] | null): string {
  const d = (entry.detail ?? {}) as Record<string, unknown>;
  switch (entry.action) {
    case "tenant.create": {
      const plan = planText(d.plan, catalog);
      return `Alta del restaurante${d.name ? ` «${d.name}»` : ""}${d.username ? ` con el usuario ${d.username}` : ""}${
        plan ? `. Servicios: ${plan}` : ""
      }.`;
    }
    case "tenant.enable":
      return "Restaurante reactivado: vuelve a poder entrar en el portal y sincronizar los TPV.";
    case "tenant.disable":
      return "Restaurante suspendido: sin acceso al portal y con los TPV desconectados de la nube.";
    case "tenant.rename":
      return `Nombre cambiado de «${String(d.from ?? "")}» a «${String(d.to ?? "")}».`;
    case "tenant.reset-password":
      return "Contraseña del portal regenerada.";
    case "device.revoke":
      return `TPV${d.name ? ` «${d.name}»` : ""} desvinculado.`;
    case "modules.update": {
      const changes = Array.isArray(d.changes) ? (d.changes as Change[]) : [];
      if (!changes.length) return "Servicios modificados.";
      return `Cambio de servicios: ${changes.map((c) => changeText(c, catalog)).join("; ")}.`;
    }
    default:
      return entry.action;
  }
}
