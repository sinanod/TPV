export type TableView = {
  restaurant: string;
  /** Logo del ticket del restaurante, si tiene */
  logoUrl: string | null;
  table: string;
  onlinePayments: { enabled: boolean; demo: boolean };
  bill: {
    lines: {
      /** null si el TPV no permite elegir esa línea */
      lineId: number | null;
      name: string;
      qty: number;
      unitCents: number;
      totalCents: number;
      /** Unidades que aún se pueden elegir para pagar */
      availableQty: number;
    }[];
    totalCents: number;
    paidCents: number;
    pendingCents: number;
  } | null;
};

export type PaymentView = {
  id: string;
  status: "CREATED" | "SUCCEEDED" | "FAILED" | "CANCELLED";
  amountCents: number;
  restaurant: string;
  /** null si es el pago de un pedido online para recoger */
  table: string | null;
  tableToken: string | null;
  order: { number: number; token: string } | null;
  /** Adónde volver al terminar o cancelar el pago */
  returnUrl: string;
  email: string | null;
  registeredByRestaurant: boolean;
  refundCents: number;
  receipt: { status: "PENDING" | "SENT" | "FAILED" } | null;
  demo: boolean;
};

export type MenuProduct = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  allergens: string[];
  imageUrl: string | null;
};

export type MenuView = {
  restaurant: { name: string; address: string; phone: string; pickupNote: string; logoUrl: string | null };
  ordering: {
    accepting: boolean;
    reason: string | null;
    /** Tramos de hoy, "HH:MM" en hora de Madrid */
    today: [string, string][];
    prepMinutes: number;
    /** Horas de recogida que se pueden elegir (ISO) */
    slots: string[];
    demo: boolean;
  };
  allergens: Record<string, string>;
  menu: { id: string; name: string; products: MenuProduct[] }[];
};

export type NewOrder = {
  items: { productId: string; qty: number }[];
  name: string;
  phone: string;
  email: string;
  notes?: string;
  pickupAt: string;
};

export type PublicOrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "ACCEPTED"
  | "READY"
  | "PICKED_UP"
  | "CANCELLED"
  | "EXPIRED"
  | "FAILED";

export type OrderView = {
  number: number;
  status: PublicOrderStatus;
  customerName: string;
  pickupAt: string;
  pickupTime: string;
  items: { name: string; qty: number; totalCents: number }[];
  totalCents: number;
  notes: string;
  cancelReason: string | null;
  refundStatus: "PENDING" | "DONE" | "FAILED" | null;
  restaurant: { name: string; slug: string; address: string; phone: string; pickupNote: string };
  payment: { id: string; status: PaymentView["status"]; demo: boolean } | null;
};

export class PublicError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/public${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: "omit",
    });
  } catch {
    throw new PublicError(0, "No hay conexión. Comprueba tu internet y vuelve a intentarlo.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fallback =
      res.status === 400
        ? "Revisa los datos"
        : res.status === 429
          ? "Demasiados intentos seguidos. Espera unos minutos."
          : "Algo ha fallado. Inténtalo de nuevo.";
    throw new PublicError(res.status, (data as { error?: string }).error ?? fallback);
  }
  return data as T;
}

export const publicApi = {
  table: (token: string) => call<TableView>(`/tables/${encodeURIComponent(token)}`),
  /** Un importe, o los artículos elegidos (entonces el importe lo calcula el servidor) */
  pay: (token: string, what: { amountCents: number } | { items: { lineId: number; qty: number }[] }, email: string) =>
    call<{ paymentId: string; amountCents: number; redirectUrl: string }>(
      `/tables/${encodeURIComponent(token)}/payments`,
      "POST",
      { ...what, ...(email ? { email } : {}) },
    ),
  payment: (id: string) => call<PaymentView>(`/payments/${encodeURIComponent(id)}`),
  demoConfirm: (id: string) => call(`/payments/${encodeURIComponent(id)}/demo/confirm`, "POST"),
  demoCancel: (id: string) => call(`/payments/${encodeURIComponent(id)}/demo/cancel`, "POST"),
  menu: (slug: string) => call<MenuView>(`/r/${encodeURIComponent(slug)}`),
  createOrder: (slug: string, order: NewOrder) =>
    call<{ orderToken: string; number: number; totalCents: number; redirectUrl: string }>(
      `/r/${encodeURIComponent(slug)}/orders`,
      "POST",
      order,
    ),
  order: (token: string) => call<OrderView>(`/orders/${encodeURIComponent(token)}`),
};

const eur = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" });
export const euros = (cents: number) => eur.format(cents / 100);

/** Las horas de recogida son siempre hora de España, esté donde esté el móvil del cliente. */
const madridTime = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
export const pickupTime = (iso: string) => madridTime.format(new Date(iso));

/** Teléfono para un enlace tel: */
export const telHref = (phone: string) => `tel:${phone.replace(/[^+0-9]/g, "")}`;
