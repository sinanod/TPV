import { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { prisma } from "../db";
import { h, HttpError } from "../lib/http";
import { publicBaseUrl } from "../lib/urls";
import { ALLERGENS, declaredAllergens } from "../lib/allergens";
import { getPaymentProvider } from "../payments/providers";
import { createOnlineOrder, orderItems, orderingStatus } from "../onlineOrders/service";

// Páginas públicas de pedidos online: la carta de cada restaurante en
// /r/<slug> (también incrustada en su web) y el seguimiento en /pedido/<token>.

export const publicOrdersRouter = Router();

// Crear pedidos es lo único que cuesta (abre un cobro): límite propio por IP
const orderLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: 20,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Demasiados pedidos seguidos. Espera unos minutos." },
});

async function tenantBySlug(slug: string) {
  const tenant = await prisma.tenant.findUnique({ where: { slug }, include: { settings: true } });
  if (!tenant || !tenant.active) throw new HttpError(404, "No encontramos este restaurante");
  return tenant;
}

const imageUrl = (id: string | null) => (id ? `/api/public/images/${id}` : null);

publicOrdersRouter.get(
  "/r/:slug",
  h(async (req, res) => {
    const tenant = await tenantBySlug(req.params.slug);
    const s = tenant.settings;
    const status = await orderingStatus(tenant.id, s);
    const categories = await prisma.category.findMany({
      where: { tenantId: tenant.id },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      include: {
        products: {
          // Sin alérgenos declarados no se vende online (se filtra abajo)
          where: { available: true, onlineAvailable: true },
          orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
        },
      },
    });
    res.set("Cache-Control", "no-store");
    res.json({
      restaurant: {
        name: s?.tradeName || tenant.name,
        address: s?.address ?? "",
        phone: s?.phone ?? "",
        pickupNote: s?.pickupNote ?? "",
        logoUrl: s?.ticketLogoHash ? `/api/public/r/${tenant.slug}/logo?v=${s.ticketLogoHash}` : null,
      },
      ordering: {
        accepting: status.accepting,
        reason: status.reason,
        today: status.window.today,
        prepMinutes: s?.pickupPrepMinutes ?? 20,
        slots: status.accepting ? status.window.slots.map((d) => d.toISOString()) : [],
        demo: getPaymentProvider()?.name === "demo",
      },
      allergens: ALLERGENS,
      menu: categories
        .map((c) => ({
          id: c.id,
          name: c.name,
          products: c.products
            .filter((p) => declaredAllergens(p.allergens) !== null)
            .map((p) => ({
              id: p.id,
              name: p.name,
              description: p.description,
              priceCents: Math.round(p.price * 100),
              allergens: declaredAllergens(p.allergens),
              imageUrl: imageUrl(p.imageId),
            })),
        }))
        .filter((c) => c.products.length > 0),
    });
  }),
);

publicOrdersRouter.get(
  "/r/:slug/logo",
  h(async (req, res) => {
    const tenant = await prisma.tenant.findUnique({ where: { slug: req.params.slug }, select: { id: true } });
    const logo =
      tenant &&
      (await prisma.tenantSettings.findUnique({ where: { tenantId: tenant.id }, select: { ticketLogo: true } }))?.ticketLogo;
    if (!logo) throw new HttpError(404, "Sin logo");
    res.set({ "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" });
    res.send(Buffer.from(logo));
  }),
);

publicOrdersRouter.get(
  "/images/:id",
  h(async (req, res) => {
    const image = await prisma.productImage.findUnique({ where: { id: req.params.id } });
    if (!image) throw new HttpError(404, "Imagen no encontrada");
    // Cada foto nueva tiene otro id: se puede cachear para siempre
    res.set({ "Content-Type": image.mime, "Cache-Control": "public, max-age=31536000, immutable" });
    res.send(Buffer.from(image.data));
  }),
);

const orderSchema = z.object({
  items: z
    .array(z.object({ productId: z.string().uuid(), qty: z.number().int().min(1).max(50) }))
    .min(1, "El pedido está vacío")
    .max(60),
  name: z.string().trim().min(2, "Escribe tu nombre").max(80),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{9,20}$/, "Escribe un teléfono válido"),
  email: z.string().trim().email("Escribe un email válido").max(200),
  notes: z.string().trim().max(300).default(""),
  pickupAt: z.coerce.date(),
});

publicOrdersRouter.post(
  "/r/:slug/orders",
  orderLimiter,
  h(async (req, res) => {
    const parsed = orderSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Datos del pedido no válidos");
    const tenant = await tenantBySlug(req.params.slug);
    const { order, redirectUrl } = await createOnlineOrder(tenant.id, parsed.data, publicBaseUrl(req));
    res.status(201).json({ orderToken: order.token, number: order.number, totalCents: order.totalCents, redirectUrl });
  }),
);

publicOrdersRouter.get(
  "/orders/:token",
  h(async (req, res) => {
    const order = await prisma.onlineOrder.findUnique({
      where: { token: req.params.token },
      include: { payment: true, tenant: { include: { settings: true } } },
    });
    if (!order) throw new HttpError(404, "Pedido no encontrado");
    const s = order.tenant.settings;
    const pickup = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit" });
    res.set("Cache-Control", "no-store");
    res.json({
      number: order.number,
      status: order.status,
      customerName: order.customerName,
      pickupAt: order.pickupAt,
      pickupTime: pickup.format(order.pickupAt),
      items: orderItems(order.items).map((i) => ({ name: i.name, qty: i.qty, totalCents: i.unitCents * i.qty })),
      totalCents: order.totalCents,
      notes: order.notes,
      cancelReason: order.cancelReason,
      refundStatus: order.refundStatus,
      restaurant: {
        name: s?.tradeName || order.tenant.name,
        slug: order.tenant.slug,
        address: s?.address ?? "",
        phone: s?.phone ?? "",
        pickupNote: s?.pickupNote ?? "",
      },
      // Para retomar el pago si el cliente cerró la pasarela sin terminar
      payment: order.payment
        ? { id: order.payment.id, status: order.payment.status, demo: order.payment.provider === "demo" }
        : null,
    });
  }),
);
