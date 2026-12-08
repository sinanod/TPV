import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { HttpError } from "../lib/http";
import { declaredAllergens } from "../lib/allergens";
import { orderingWindow, SLOT_MINUTES, WeeklyHours, weeklyHoursSchema } from "../lib/hours";
import { getPaymentProvider, getPaymentProviderByName } from "../payments/providers";
import { emitToDevices, emitToPortal, isTenantOnline } from "../realtime";
import { hasModule } from "../lib/modules";

// Pedidos online para recoger. Ciclo de vida:
//   PENDING_PAYMENT → (pago) PAID → (un TPV lo reclama) ACCEPTED → READY → PICKED_UP
//   PENDING_PAYMENT → EXPIRED si no se paga
//   PAID → FAILED (+ devolución) si ningún TPV lo recoge a tiempo
//   ACCEPTED/READY → CANCELLED (+ devolución) si el restaurante lo cancela
// Los pedidos se aceptan solos: el TPV que lo reclama imprime la comanda.

/** Sin pagar en este tiempo, el pedido caduca */
export const PAYMENT_TIMEOUT_MS = 30 * 60_000;
/** Pagado y sin que ningún TPV lo recoja en este tiempo: se devuelve el dinero */
export const DELIVERY_TIMEOUT_MS = 5 * 60_000;
/** Mismo límite que la factura simplificada que emite el TPV */
export const MAX_ORDER_CENTS = 300_000;

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "ACCEPTED"
  | "READY"
  | "PICKED_UP"
  | "CANCELLED"
  | "EXPIRED"
  | "FAILED";

export interface OrderItem {
  productId: string;
  name: string;
  qty: number;
  unitCents: number;
  taxRate: number;
}

export const orderItems = (json: Prisma.JsonValue) => json as unknown as OrderItem[];

export function parseHours(json: Prisma.JsonValue | null): WeeklyHours | null {
  const parsed = weeklyHoursSchema.safeParse(json);
  return parsed.success ? parsed.data : null;
}

type Settings = NonNullable<Awaited<ReturnType<typeof prisma.tenantSettings.findUnique>>>;

/** Si ahora mismo se pueden hacer pedidos y por qué no, en palabras del cliente. */
export async function orderingStatus(tenantId: string, s: Settings | null, now = new Date()) {
  const window = orderingWindow(parseHours(s?.onlineOrderHours ?? null), s?.pickupPrepMinutes ?? 20, now);
  let reason: string | null = null;
  if (!s?.onlineOrdersEnabled || !(await hasModule(tenantId, "pedidos_online"))) {
    reason = "Este restaurante no acepta pedidos online";
  } else if (!getPaymentProvider()) reason = "Los pedidos online no están disponibles en este momento";
  else if (s.onlineOrdersPaused) reason = "Ahora mismo no aceptamos pedidos online. Vuelve a intentarlo en un rato.";
  else if (!window.open)
    reason = window.nextOpening ? `Cerrado ahora. Hoy abrimos pedidos a las ${window.nextOpening}.` : "Cerrado ahora.";
  // Sin un TPV conectado el pedido no llegaría a cocina: mejor no cobrarlo
  else if (!(await isTenantOnline(tenantId))) reason = "Los pedidos online no están disponibles en este momento";
  return { accepting: reason === null, reason, window };
}

export interface NewOrderInput {
  items: { productId: string; qty: number }[];
  name: string;
  phone: string;
  email: string;
  notes: string;
  pickupAt: Date;
}

/** Crea el pedido con los precios de la carta (nunca los del cliente) y abre el cobro. */
export async function createOnlineOrder(tenantId: string, input: NewOrderInput, baseUrl: string) {
  const settings = await prisma.tenantSettings.findUnique({ where: { tenantId } });
  const status = await orderingStatus(tenantId, settings);
  if (!status.accepting) throw new HttpError(409, status.reason!);
  // Con margen de una hora de recogida: quien tenía la página abierta unos
  // minutos puede haber elegido la primera, que acaba de dejar de ofrecerse
  const slots = status.window.slots;
  const t = input.pickupAt.getTime();
  const justExpired = slots.length > 0 && t === slots[0].getTime() - SLOT_MINUTES * 60_000 && t > Date.now();
  if (!slots.some((s) => s.getTime() === t) && !justExpired) {
    throw new HttpError(409, "Esa hora de recogida ya no está disponible: elige otra");
  }

  const wanted = new Map<string, number>();
  for (const i of input.items) wanted.set(i.productId, (wanted.get(i.productId) ?? 0) + i.qty);
  const products = await prisma.product.findMany({
    where: { tenantId, id: { in: [...wanted.keys()] } },
  });
  const byId = new Map(products.map((p) => [p.id, p]));
  const items: OrderItem[] = [];
  for (const [productId, qty] of wanted) {
    const p = byId.get(productId);
    if (!p || !p.available || !p.onlineAvailable || declaredAllergens(p.allergens) === null) {
      throw new HttpError(409, `${p?.name ?? "Un producto"} ya no está disponible: revisa tu pedido`);
    }
    if (qty > 50) throw new HttpError(400, "Como mucho 50 unidades de cada producto");
    items.push({ productId, name: p.name, qty, unitCents: Math.round(p.price * 100), taxRate: p.taxRate });
  }
  const totalCents = items.reduce((s, i) => s + i.unitCents * i.qty, 0);
  if (totalCents <= 0) throw new HttpError(400, "El pedido está vacío");
  if (totalCents > MAX_ORDER_CENTS) throw new HttpError(409, "Los pedidos online no pueden superar 3.000 €");

  const provider = getPaymentProvider()!;
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
  const order = await prisma.$transaction(async (tx) => {
    const { onlineOrderSeq } = await tx.tenantSettings.update({
      where: { tenantId },
      data: { onlineOrderSeq: { increment: 1 } },
    });
    return tx.onlineOrder.create({
      data: {
        tenantId,
        number: onlineOrderSeq,
        customerName: input.name,
        customerPhone: input.phone,
        customerEmail: input.email.toLowerCase(),
        notes: input.notes,
        pickupAt: input.pickupAt,
        items: items as unknown as Prisma.InputJsonValue,
        totalCents,
        payment: {
          create: {
            tenantId,
            amountCents: totalCents,
            email: input.email.toLowerCase(),
            provider: provider.name,
          },
        },
      },
      include: { payment: true },
    });
  });

  const checkout = await provider.createCheckout({
    paymentId: order.payment!.id,
    amountCents: totalCents,
    description: `${settings?.tradeName || tenant.name} · Pedido ${order.number}`,
    returnUrl: `${baseUrl}/pedido/${order.token}`,
  });
  if (checkout.providerRef) {
    await prisma.onlinePayment.update({ where: { id: order.payment!.id }, data: { providerRef: checkout.providerRef } });
  }
  emitToPortal(tenantId, "orders:updated");
  return { order, redirectUrl: checkout.redirectUrl };
}

/** Pago confirmado por la pasarela: el pedido pasa a la cola de los TPV. */
export async function onOrderPaid(onlineOrderId: string) {
  const updated = await prisma.onlineOrder.updateMany({
    where: { id: onlineOrderId, status: "PENDING_PAYMENT" },
    data: { status: "PAID", paidAt: new Date() },
  });
  if (!updated.count) return;
  const order = await prisma.onlineOrder.findUniqueOrThrow({ where: { id: onlineOrderId } });
  emitToDevices(order.tenantId, "online-orders:pending");
  emitToPortal(order.tenantId, "orders:updated");
}

/** Lo que necesita el TPV para crear la comanda. */
export function deviceView(o: Prisma.OnlineOrderGetPayload<{ include: { payment: true } }>) {
  return {
    id: o.id,
    number: o.number,
    customerName: o.customerName,
    customerPhone: o.customerPhone,
    customerEmail: o.customerEmail,
    notes: o.notes,
    pickupAt: o.pickupAt,
    items: orderItems(o.items),
    totalCents: o.totalCents,
    paymentId: o.payment?.id ?? null,
    status: o.status,
  };
}

/** Pedidos que un TPV tiene que registrar: los pagados sin dueño y los que reclamó y aún no confirmó. */
export async function pendingForDevice(tenantId: string, deviceId: string) {
  const orders = await prisma.onlineOrder.findMany({
    where: {
      tenantId,
      OR: [{ status: "PAID" }, { claimedByDeviceId: deviceId, localOrderUuid: null, status: { in: ["ACCEPTED", "READY"] } }],
    },
    orderBy: { paidAt: "asc" },
    include: { payment: true },
  });
  return orders.map(deviceView);
}

/**
 * Un TPV se queda con el pedido. Atómico: si hay varios TPV, solo uno lo
 * imprime. Reclamarlo otra vez el mismo TPV (reintento) también vale.
 */
export async function claimOrder(tenantId: string, deviceId: string, orderId: string) {
  const claimed = await prisma.onlineOrder.updateMany({
    where: { id: orderId, tenantId, status: "PAID" },
    data: { status: "ACCEPTED", claimedByDeviceId: deviceId, acceptedAt: new Date() },
  });
  const order = await prisma.onlineOrder.findFirst({ where: { id: orderId, tenantId }, include: { payment: true } });
  if (!order) throw new HttpError(404, "Pedido no encontrado");
  if (!claimed.count && order.claimedByDeviceId !== deviceId) {
    throw new HttpError(409, "Este pedido ya no está pendiente");
  }
  if (claimed.count) {
    await queueOrderEmail(order.id, "ORDER_CONFIRMED", order.customerEmail, order.tenantId);
    emitToPortal(tenantId, "orders:updated");
  }
  return deviceView(order);
}

export async function queueOrderEmail(onlineOrderId: string, kind: string, to: string, tenantId: string) {
  await prisma.emailMessage.upsert({
    where: { onlineOrderId_kind: { onlineOrderId, kind } },
    create: { tenantId, onlineOrderId, kind, to },
    update: {},
  });
}

/** Devuelve el cobro de un pedido. Si la pasarela falla queda marcado para hacerlo a mano. */
export async function refundOrder(orderId: string) {
  const order = await prisma.onlineOrder.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
  const payment = order.payment;
  if (!payment || payment.status !== "SUCCEEDED" || payment.refundedAt) return;
  await prisma.onlineOrder.update({ where: { id: orderId }, data: { refundStatus: "PENDING", refundError: null } });
  try {
    const provider = getPaymentProviderByName(payment.provider);
    if (!provider) throw new Error(`La pasarela «${payment.provider}» ya no está configurada`);
    const { refundRef } = await provider.refund({
      paymentId: payment.id,
      providerRef: payment.providerRef,
      amountCents: payment.amountCents,
    });
    await prisma.$transaction([
      prisma.onlinePayment.update({
        where: { id: payment.id },
        data: { refundedAt: new Date(), refundRef, refundCents: payment.amountCents },
      }),
      prisma.onlineOrder.update({ where: { id: orderId }, data: { refundStatus: "DONE" } }),
    ]);
  } catch (e) {
    await prisma.onlineOrder.update({
      where: { id: orderId },
      data: { refundStatus: "FAILED", refundError: e instanceof Error ? e.message : String(e) },
    });
  }
  emitToPortal(order.tenantId, "orders:updated");
}

const NEXT: Record<string, OrderStatus[]> = {
  READY: ["ACCEPTED"],
  PICKED_UP: ["ACCEPTED", "READY"],
  CANCELLED: ["ACCEPTED", "READY"],
};

/** Cambio de estado que comunica el TPV (por la cola de eventos). */
export async function applyDeviceStatus(
  tenantId: string,
  data: { onlineOrderId: string; status: "READY" | "PICKED_UP" | "CANCELLED"; reason?: string | null; at: Date },
) {
  const stamp = { READY: "readyAt", PICKED_UP: "pickedUpAt", CANCELLED: "cancelledAt" }[data.status];
  const updated = await prisma.onlineOrder.updateMany({
    where: { id: data.onlineOrderId, tenantId, status: { in: NEXT[data.status] } },
    data: {
      status: data.status,
      [stamp]: data.at,
      ...(data.status === "CANCELLED" ? { cancelReason: data.reason || "Cancelado por el restaurante" } : {}),
    },
  });
  if (!updated.count) return;
  const order = await prisma.onlineOrder.findUniqueOrThrow({ where: { id: data.onlineOrderId } });
  if (data.status === "READY") await queueOrderEmail(order.id, "ORDER_READY", order.customerEmail, tenantId);
  if (data.status === "CANCELLED") {
    await refundOrder(order.id);
    await queueOrderEmail(order.id, "ORDER_CANCELLED", order.customerEmail, tenantId);
  }
  emitToPortal(tenantId, "orders:updated");
}

/** Pedidos sin pagar que caducan y pagados que ningún TPV ha recogido (se devuelven). */
export async function runOnlineOrderTimeouts(now = new Date()) {
  const expired = await prisma.onlineOrder.findMany({
    where: { status: "PENDING_PAYMENT", createdAt: { lt: new Date(now.getTime() - PAYMENT_TIMEOUT_MS) } },
    select: { id: true },
  });
  for (const { id } of expired) {
    const r = await prisma.onlineOrder.updateMany({ where: { id, status: "PENDING_PAYMENT" }, data: { status: "EXPIRED" } });
    if (r.count) await prisma.onlinePayment.updateMany({ where: { onlineOrderId: id, status: "CREATED" }, data: { status: "CANCELLED" } });
  }

  const stuck = await prisma.onlineOrder.findMany({
    where: { status: "PAID", paidAt: { lt: new Date(now.getTime() - DELIVERY_TIMEOUT_MS) } },
  });
  for (const o of stuck) {
    const r = await prisma.onlineOrder.updateMany({
      where: { id: o.id, status: "PAID" },
      data: {
        status: "FAILED",
        cancelledAt: now,
        cancelReason: "El pedido no ha llegado al restaurante (el TPV no estaba conectado)",
      },
    });
    if (!r.count) continue;
    await refundOrder(o.id);
    await queueOrderEmail(o.id, "ORDER_CANCELLED", o.customerEmail, o.tenantId);
    emitToPortal(o.tenantId, "orders:updated");
  }
}

export function startOnlineOrderTimeouts(intervalMs = 30_000) {
  return setInterval(() => void runOnlineOrderTimeouts().catch((e) => console.error("[pedidos]", e)), intervalMs);
}
