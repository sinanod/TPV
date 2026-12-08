import { getServerUrl } from "./config";
import type {
  Category,
  CloudStatus,
  DashboardSummary,
  FailedPrintJob,
  HandheldsResponse,
  InvoiceListItem,
  OnlineOrdersResponse,
  InvoiceRef,
  Order,
  PaymentResponse,
  PrintResult,
  User,
  Zone,
} from "../types";

const TOKEN_KEY = "tpv_token";
const USER_KEY = "tpv_user";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getStoredUser(): User | null {
  const raw = localStorage.getItem(USER_KEY);
  return raw ? (JSON.parse(raw) as User) : null;
}

export function setStoredUser(user: User | null) {
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user));
  else localStorage.removeItem(USER_KEY);
}

// Identifica este navegador ante el TPV: desde otro equipo cuenta como
// comandero y necesita licencia (el PC del propio TPV no cuenta).
const DEVICE_KEY = "tpv_device_id";

function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    // crypto.randomUUID solo existe en contextos seguros (https/localhost)
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

/** El servidor ha cerrado la sesión de este dispositivo (desactivado o sin licencia). */
export const SESSION_ENDED_EVENT = "tpv:session-ended";

class ApiError extends Error {}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${getServerUrl()}/api${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      "X-TPV-Client": "web",
      "X-TPV-Device": deviceId(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 403 && body.code === "HANDHELD_NOT_ALLOWED" && token) {
      window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT, { detail: body.error }));
    }
    throw new ApiError(body.error || `Error ${res.status}`);
  }
  return body as T;
}

export const api = {
  login: (pin: string) =>
    request<{ token: string; user: User }>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ pin }),
    }),
  zones: () => request<Zone[]>("/zones"),
  categories: () => request<Category[]>("/categories"),
  openTable: (tableId: number) =>
    request<{ table: Zone["tables"][number]; order: Order }>(`/tables/${tableId}/open`, {
      method: "POST",
    }),
  requestBill: (tableId: number) =>
    request(`/tables/${tableId}/request-bill`, { method: "POST" }),
  orderForTable: (tableId: number) => request<Order>(`/orders/table/${tableId}`),
  addLines: (orderId: number, lines: { productId: number; qty: number; note?: string }[]) =>
    request<Order>(`/orders/${orderId}/lines`, {
      method: "POST",
      body: JSON.stringify({ lines }),
    }),
  deleteLine: (orderId: number, lineId: number) =>
    request<Order>(`/orders/${orderId}/lines/${lineId}`, { method: "DELETE" }),
  sendOrder: (orderId: number) =>
    request<Order & { prints: PrintResult[] }>(`/orders/${orderId}/send`, { method: "POST" }),
  addPayment: (
    orderId: number,
    data: {
      method: "CASH" | "CARD";
      /** Sin `items`: el importe a cobrar */
      amount?: number;
      /** Cobro por artículos: el servidor calcula el importe */
      items?: { lineId: number; qty: number }[];
      tendered?: number;
      email?: string;
    },
  ) => request<PaymentResponse>(`/orders/${orderId}/payments`, { method: "POST", body: JSON.stringify(data) }),
  printBill: (orderId: number) => request<PrintResult>(`/orders/${orderId}/print-bill`, { method: "POST" }),
  invoices: () => request<InvoiceListItem[]>("/invoices"),
  onlineOrders: () => request<OnlineOrdersResponse>("/online-orders"),
  onlineOrderReady: (id: number) => request<{ fulfillment: string }>(`/online-orders/${id}/ready`, { method: "POST" }),
  onlineOrderPickedUp: (id: number) => request<{ fulfillment: string }>(`/online-orders/${id}/picked-up`, { method: "POST" }),
  cancelOnlineOrder: (id: number, reason: string) =>
    request<{ rectification: string }>(`/online-orders/${id}/cancel`, { method: "POST", body: JSON.stringify({ reason }) }),
  pauseOnlineOrders: (paused: boolean) =>
    request<{ paused: boolean }>("/online-orders/pause", { method: "POST", body: JSON.stringify({ paused }) }),
  printInvoice: (invoiceId: number) => request<PrintResult>(`/invoices/${invoiceId}/print`, { method: "POST" }),
  emailInvoice: (invoiceId: number, email: string) =>
    request(`/invoices/${invoiceId}/email`, { method: "POST", body: JSON.stringify({ email }) }),
  failedPrintJobs: () => request<FailedPrintJob[]>("/print-jobs/failed"),
  retryPrintJob: (jobId: number) => request<PrintResult>(`/print-jobs/${jobId}/retry`, { method: "POST" }),
  dismissPrintJob: (jobId: number) => request(`/print-jobs/${jobId}/dismiss`, { method: "POST" }),
  closeOrder: (orderId: number, paymentMethod: "CASH" | "CARD") =>
    request<{ invoice: InvoiceRef | null; receiptPrint: PrintResult | null }>(`/orders/${orderId}/close`, {
      method: "POST",
      body: JSON.stringify({ paymentMethod }),
    }),
  dashboardSummary: () => request<DashboardSummary>("/dashboard/summary"),
  cloudStatus: () => request<CloudStatus>("/setup/cloud"),
  cloudLink: (data: { cloudUrl: string; username: string; password: string; deviceName?: string }) =>
    request<CloudStatus>("/setup/cloud/link", { method: "POST", body: JSON.stringify(data) }),
  cloudUnlink: (password: string) =>
    request<CloudStatus>("/setup/cloud/unlink", { method: "POST", body: JSON.stringify({ password }) }),
  handhelds: () => request<HandheldsResponse>("/handhelds"),
  revokeHandheld: (id: number) => request<HandheldsResponse>(`/handhelds/${id}/revoke`, { method: "POST" }),
  reactivateHandheld: (id: number) => request<HandheldsResponse>(`/handhelds/${id}/reactivate`, { method: "POST" }),
  deleteHandheld: (id: number) => request<HandheldsResponse>(`/handhelds/${id}`, { method: "DELETE" }),
  cloudSyncNow: () => request<CloudStatus>("/setup/cloud/sync", { method: "POST" }),
};
