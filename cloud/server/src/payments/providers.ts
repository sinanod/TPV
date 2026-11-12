import { config } from "../config";

// Pasarela para el pago desde el móvil (cuentas de mesa y pedidos online).
// Para conectar una real (Stripe, Redsys...) hay que implementar esta
// interfaz y una ruta de notificación (webhook) que marque el pago como
// SUCCEEDED con markOnlinePaymentSucceeded().

export interface CheckoutInput {
  paymentId: string;
  amountCents: number;
  description: string;
  /** Adónde vuelve el cliente al terminar */
  returnUrl: string;
}

export interface CheckoutSession {
  /** URL a la que se redirige al cliente para pagar */
  redirectUrl: string;
  providerRef: string | null;
}

export interface RefundInput {
  paymentId: string;
  providerRef: string | null;
  amountCents: number;
}

export interface PaymentProvider {
  name: string;
  createCheckout(input: CheckoutInput): Promise<CheckoutSession>;
  /** Devuelve un cobro ya hecho (pedido online cancelado). Lanza si la pasarela lo rechaza. */
  refund(input: RefundInput): Promise<{ refundRef: string | null }>;
}

/** Simula el cobro con una página propia. No mueve dinero: solo para pruebas. */
const demoProvider: PaymentProvider = {
  name: "demo",
  async createCheckout({ paymentId }) {
    return { redirectUrl: `/pago-demo/${paymentId}`, providerRef: null };
  },
  async refund({ paymentId }) {
    return { refundRef: `demo-refund-${paymentId}` };
  },
};

export function getPaymentProvider(): PaymentProvider | null {
  if (config.paymentProvider === "demo") return demoProvider;
  return null;
}

/** La pasarela con la que se hizo un cobro (para devolverlo aunque se haya cambiado de pasarela). */
export function getPaymentProviderByName(name: string): PaymentProvider | null {
  return name === demoProvider.name ? demoProvider : null;
}
