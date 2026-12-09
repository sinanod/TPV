import { Platform } from "react-native";
import * as Device from "expo-device";
import { clearLogin, getSession } from "./session";
import type {
  Category,
  DashboardSummary,
  Order,
  PaymentRequest,
  PaymentResponse,
  PrintResult,
  User,
  Zone,
} from "../types";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}

// El TPV cierra la sesión de este móvil (desactivado, sin licencia o caducada)
let sessionEnded: (message: string) => void = () => {};
export function onSessionEnded(handler: (message: string) => void) {
  sessionEnded = handler;
}

/** Cómo se verá este móvil en el panel «Comanderos» del TPV */
function deviceName() {
  if (Platform.OS === "web") return "Navegador";
  if (Platform.OS === "ios") return Device.modelName ?? "iPhone";
  const maker = Device.manufacturer ?? "";
  const model = Device.modelName ?? "";
  const name = (model.toLowerCase().startsWith(maker.toLowerCase()) ? model : `${maker} ${model}`).trim();
  return name ? (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 60) : "Android";
}
const DEVICE_NAME = deviceName();

// Enviar una comanda espera a las impresoras (hasta 30 s si son USB)
const TIMEOUT_MS = 45_000;

async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const { serverUrl, token, deviceId } = getSession();
  if (!serverUrl) throw new ApiError(0, "Indica la dirección del TPV");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${serverUrl}/api${path}`, {
      method,
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        // Licencia de comandero: el TPV cuenta los móviles por este identificador
        "X-TPV-Client": `comandero-${Platform.OS}`,
        "X-TPV-Device": deviceId,
        "X-TPV-Device-Name": encodeURIComponent(DEVICE_NAME),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      0,
      controller.signal.aborted
        ? "El TPV no responde. Revisa que el PC del TPV esté encendido."
        : "No se puede conectar con el TPV. Comprueba la dirección y que el móvil esté en la WiFi del local.",
    );
  } finally {
    clearTimeout(timer);
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string };
  if (!res.ok) {
    const message = data.error || `Error del TPV (${res.status})`;
    if (token && (res.status === 401 || (res.status === 403 && data.code === "HANDHELD_NOT_ALLOWED"))) {
      await clearLogin();
      sessionEnded(res.status === 401 ? "La sesión ha caducado. Vuelve a entrar con tu PIN." : message);
    }
    throw new ApiError(res.status, message, data.code);
  }
  return data as T;
}

export const api = {
  login: (pin: string) => request<{ token: string; user: User }>("/auth/login", "POST", { pin }),
  zones: () => request<Zone[]>("/zones"),
  categories: () => request<Category[]>("/categories"),
  summary: () => request<DashboardSummary>("/dashboard/summary"),
  openTable: (tableId: number) => request<{ order: Order }>(`/tables/${tableId}/open`, "POST"),
  /** null si la mesa no tiene cuenta abierta */
  orderForTable: async (tableId: number) => {
    try {
      return await request<Order>(`/orders/table/${tableId}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) return null;
      throw e;
    }
  },
  addLine: (orderId: number, productId: number) =>
    request<Order>(`/orders/${orderId}/lines`, "POST", { lines: [{ productId, qty: 1 }] }),
  deleteLine: (orderId: number, lineId: number) => request<Order>(`/orders/${orderId}/lines/${lineId}`, "DELETE"),
  send: (orderId: number) => request<{ prints: PrintResult[] }>(`/orders/${orderId}/send`, "POST"),
  pay: (orderId: number, body: PaymentRequest) => request<PaymentResponse>(`/orders/${orderId}/payments`, "POST", body),
  /** Mesa abierta por error: se libera sin factura */
  release: (orderId: number) => request(`/orders/${orderId}/close`, "POST", { paymentMethod: "CASH" }),
};
