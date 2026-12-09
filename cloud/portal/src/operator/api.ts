// Cliente del API del operador de la plataforma. Sesión separada de la del
// portal del restaurante (tpv_portal_token): se puede tener abierto cada uno
// en una pestaña sin que se pisen.

export type ModuleCode = "tpv" | "comandero" | "pedidos_online" | "pago_mesa";

export type CatalogModule = {
  code: ModuleCode;
  name: string;
  description: string;
  base: boolean;
  unit: string | null;
  maxQuantity: number;
};

export type ModuleState = { active: boolean; quantity: number; since: string | null };
export type TenantModules = Record<string, ModuleState>;
export type Usage = { tpv: number; comandero: number };
/** Plan completo: cantidad por servicio; 0 u omitido = no contratado. */
export type Plan = Partial<Record<ModuleCode, number>>;

export type Operator = { id: string; name: string; username: string };

export type TenantSummary = {
  id: string;
  name: string;
  username: string;
  active: boolean;
  createdAt: string;
  modules: TenantModules;
  usage: Usage;
  online: boolean;
  lastSeenAt: string | null;
  warnings: string[];
};

export type Handheld = { id: string; name: string; platform: string; lastSeenAt: string | null };

export type Device = {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
  online: boolean;
  handhelds: Handheld[];
};

export type AuditEntry = {
  id: string;
  action: string;
  detail: unknown;
  at: string;
  operator: string | null;
  tenant?: { id: string; name: string } | null;
};

export type TenantDetail = {
  id: string;
  name: string;
  username: string;
  slug: string | null;
  active: boolean;
  createdAt: string;
  settings: { tradeName: string | null; nif: string | null; onlineOrdersEnabled: boolean; onlinePaymentsEnabled: boolean } | null;
  modules: TenantModules;
  usage: Usage;
  warnings: string[];
  devices: Device[];
  audit: AuditEntry[];
};

export type CreateTenantInput = {
  name: string;
  username: string;
  password?: string;
  adminPin?: string;
  demo?: boolean;
  plan?: Plan;
};

export type CreatedTenant = { id: string; name: string; username: string; password: string; adminPin: string; slug: string | null };

const TOKEN_KEY = "tpv_operator_token";
const OPERATOR_KEY = "tpv_operator_profile";

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function getToken(): string | null {
  return storage()?.getItem(TOKEN_KEY) ?? null;
}

export function getStoredOperator(): Operator | null {
  const raw = storage()?.getItem(OPERATOR_KEY);
  if (!raw || !getToken()) return null;
  try {
    return JSON.parse(raw) as Operator;
  } catch {
    return null;
  }
}

export function saveSession(token: string, operator: Operator) {
  storage()?.setItem(TOKEN_KEY, token);
  storage()?.setItem(OPERATOR_KEY, JSON.stringify(operator));
}

export function clearSession() {
  storage()?.removeItem(TOKEN_KEY);
  storage()?.removeItem(OPERATOR_KEY);
}

let unauthorizedHandler = () => {};

/** Se llama cuando un 401 invalida la sesión guardada (caducada o cuenta borrada). */
export function onUnauthorized(handler: () => void) {
  unauthorizedHandler = handler;
}

const FIELD_NAMES: Record<string, string> = {
  name: "Nombre",
  username: "Usuario",
  password: "Contraseña",
  adminPin: "PIN de encargado",
  plan: "Servicios",
  modules: "Servicios",
  active: "Estado",
};

type ErrorBody = { error?: string; details?: unknown };

function errorMessage(status: number, body: ErrorBody) {
  const base = body.error || `Error ${status}`;
  const details =
    body.details && typeof body.details === "object" && !Array.isArray(body.details)
      ? Object.entries(body.details as Record<string, unknown>)
          .filter(([, msgs]) => Array.isArray(msgs) && msgs.length)
          .map(([field, msgs]) => `${FIELD_NAMES[field] ?? field}: ${(msgs as string[]).join(", ")}`)
      : [];
  return details.length ? `${base} (${details.join("; ")})` : base;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`/api/operator${path}`, {
      method,
      headers: {
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, "No se ha podido conectar con el servidor. Comprueba la conexión.");
  }
  if (res.status === 401 && token) {
    clearSession();
    unauthorizedHandler();
    throw new ApiError(401, "La sesión ha caducado. Vuelve a entrar.");
  }
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) throw new ApiError(res.status, errorMessage(res.status, (data ?? {}) as ErrorBody));
  return data as T;
}

const enc = encodeURIComponent;

export const api = {
  login: (username: string, password: string) =>
    request<{ token: string; operator: Operator }>("/login", "POST", { username, password }),
  me: () => request<Operator>("/me"),
  catalog: () => request<CatalogModule[]>("/catalog"),
  tenants: () => request<TenantSummary[]>("/tenants"),
  createTenant: (input: CreateTenantInput) => request<CreatedTenant>("/tenants", "POST", input),
  tenant: (id: string) => request<TenantDetail>(`/tenants/${enc(id)}`),
  setModules: (id: string, modules: Plan) => request<TenantDetail>(`/tenants/${enc(id)}/modules`, "PUT", { modules }),
  setActive: (id: string, active: boolean) => request<TenantDetail>(`/tenants/${enc(id)}/active`, "PUT", { active }),
  rename: (id: string, name: string) => request<TenantDetail>(`/tenants/${enc(id)}/name`, "PUT", { name }),
  resetPassword: (id: string) => request<{ password: string }>(`/tenants/${enc(id)}/reset-password`, "POST"),
  revokeDevice: (id: string, deviceId: string) =>
    request<TenantDetail>(`/tenants/${enc(id)}/devices/${enc(deviceId)}/revoke`, "POST"),
  audit: () => request<AuditEntry[]>("/audit"),
};
