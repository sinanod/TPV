import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { requireAuth } from "../auth";
import { h, HttpError } from "../http";
import { emitEvent } from "../realtime";
import { getSettings } from "../settings";
import { cancelPickupOrder } from "../billing";
import { invoiceIssued, orderChanged, setOnlineOrdersPaused } from "../cloud/sync";
import { enqueueOnlineOrderStatus } from "../cloud/outbox";

// Pedidos online para recoger: llegan solos (se aceptan automáticamente y la
// comanda ya está impresa); aquí se marcan como listos y recogidos, o se
// cancelan con la factura rectificativa y la devolución al cliente.
export const onlineOrdersRouter = Router();
onlineOrdersRouter.use(requireAuth);

const ACTIVE = ["RECEIVED", "READY"];

onlineOrdersRouter.get(
  "/online-orders",
  h(async (_req, res) => {
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    const orders = await prisma.order.findMany({
      // Los de hoy, y los que sigan pendientes de recoger de días anteriores
      where: { channel: "PICKUP", OR: [{ createdAt: { gte: since } }, { fulfillment: { in: ACTIVE } }] },
      orderBy: [{ pickupAt: "asc" }],
      include: {
        lines: { include: { product: true }, orderBy: { createdAt: "asc" } },
        invoice: { select: { numSerie: true, rectifiedBy: { select: { numSerie: true } } } },
      },
    });
    const { onlineOrders } = await getSettings();
    const link = await prisma.cloudLink.findUnique({ where: { id: 1 } });
    res.json({
      state: { ...onlineOrders, linked: !!link },
      orders: orders.map((o) => ({
        id: o.id,
        number: o.onlineNumber,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        pickupAt: o.pickupAt,
        notes: o.notes,
        fulfillment: o.fulfillment,
        createdAt: o.createdAt,
        total: o.lines.reduce((s, l) => s + Math.round(l.qty * l.unitPrice * 100), 0) / 100,
        lines: o.lines.map((l) => ({ qty: l.qty, name: l.product.name })),
        invoice: o.invoice?.numSerie ?? null,
        rectification: o.invoice?.rectifiedBy?.numSerie ?? null,
      })),
    });
  }),
);

async function pickupOrder(id: string) {
  const order = await prisma.order.findUnique({ where: { id: Number(id) } });
  if (!order || order.channel !== "PICKUP" || !order.onlineOrderId) throw new HttpError(404, "Pedido no encontrado");
  return order;
}

const NEXT = { ready: { from: ["RECEIVED"], to: "READY" }, "picked-up": { from: ["RECEIVED", "READY"], to: "PICKED_UP" } } as const;

for (const [action, step] of Object.entries(NEXT)) {
  onlineOrdersRouter.post(
    `/online-orders/:id/${action}`,
    h(async (req, res) => {
      const order = await pickupOrder(req.params.id);
      if (!(step.from as readonly string[]).includes(order.fulfillment ?? "")) {
        throw new HttpError(409, "Este pedido ya no está en ese estado");
      }
      await prisma.order.update({ where: { id: order.id }, data: { fulfillment: step.to } });
      // La nube avisa al cliente por email («tu pedido está listo»)
      await enqueueOnlineOrderStatus(order.onlineOrderId!, step.to);
      await orderChanged(order.id); // también envía ya la cola a la nube
      emitEvent("online-orders:updated", {});
      res.json({ fulfillment: step.to });
    }),
  );
}

onlineOrdersRouter.post(
  "/online-orders/:id/cancel",
  h(async (req, res) => {
    const parsed = z.object({ reason: z.string().trim().min(3).max(200) }).safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Indica el motivo de la cancelación (se le envía al cliente)");
    const { reason } = parsed.data;
    const order = await pickupOrder(req.params.id);
    const result = await cancelPickupOrder(order.id);
    // La rectificativa se remite a la AEAT como cualquier factura; la nube
    // devuelve el dinero al cliente y le avisa con el motivo
    await invoiceIssued(result.rectificationId);
    await enqueueOnlineOrderStatus(result.onlineOrderId, "CANCELLED", reason);
    await orderChanged(order.id);
    emitEvent("online-orders:updated", {});
    const rectification = await prisma.invoice.findUniqueOrThrow({ where: { id: result.rectificationId } });
    res.json({ fulfillment: "CANCELLED", rectification: rectification.numSerie });
  }),
);

onlineOrdersRouter.post(
  "/online-orders/pause",
  h(async (req, res) => {
    const parsed = z.object({ paused: z.boolean() }).safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Petición no válida");
    const { paused } = parsed.data;
    await setOnlineOrdersPaused(paused);
    res.json({ paused });
  }),
);
