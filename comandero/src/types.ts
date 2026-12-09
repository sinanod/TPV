// Lo que devuelve la API del servidor local del TPV (server/)

export type Role = "ADMIN" | "WAITER" | "KITCHEN";

export interface User {
  id: number;
  name: string;
  role: Role;
}

export type TableStatus = "FREE" | "OCCUPIED" | "BILL_REQUESTED";

export interface TableInfo {
  id: number;
  number: number;
  capacity: number;
  status: TableStatus;
  zoneId: number;
}

export interface Zone {
  id: number;
  name: string;
  tables: TableInfo[];
}

export interface Product {
  id: number;
  name: string;
  price: number;
  available: boolean;
  categoryId: number;
}

/** Familia de productos: su impresora decide dónde sale cada plato */
export interface Category {
  id: number;
  name: string;
  printerId: number | null;
  products: Product[];
}

export interface OrderLine {
  id: number;
  productId: number;
  qty: number;
  unitPrice: number;
  note: string | null;
  /** PENDING hasta que se envía a cocina/barra */
  status: string;
  product: Product;
  /** Unidades ya pagadas eligiendo artículos */
  paidQty?: number;
}

export type PaymentMethod = "CASH" | "CARD" | "ONLINE";

export interface Payment {
  id: number;
  method: PaymentMethod;
  amount: number;
  tendered: number | null;
  email: string | null;
  refundAmount: number;
  items?: { orderLineId: number; qty: number }[] | null;
}

export interface InvoiceRef {
  id: number;
  uuid: string;
  numSerie: string;
}

export interface Order {
  id: number;
  status: string;
  tableId: number;
  lines: OrderLine[];
  payments: Payment[];
  total: number;
  paid: number;
  pending: number;
  invoice: InvoiceRef | null;
}

export interface PrintResult {
  jobId: number;
  printerName: string;
  ok: boolean;
  error: string | null;
}

export interface PaymentRequest {
  method: "CASH" | "CARD";
  /** Sin `items`: el importe de este pago */
  amount?: number;
  /** Solo efectivo, para calcular el cambio */
  tendered?: number;
  /** La nube manda el ticket por correo al cerrar la cuenta */
  email?: string;
  /** Cobro por artículos: el servidor calcula el importe */
  items?: { lineId: number; qty: number }[];
}

export interface PaymentResponse {
  order: Order;
  change: number;
  /** Solo cuando este pago completa la cuenta */
  invoice: InvoiceRef | null;
  receiptPrint: PrintResult | null;
}

export interface DashboardSummary {
  ordersToday: number;
  revenueToday: number;
  averageTicket: number;
  tables: { free: number; occupied: number; billRequested: number };
}
