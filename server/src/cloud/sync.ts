import crypto from "crypto";
import { io, Socket } from "socket.io-client";
import { prisma } from "../db";
import { HttpError } from "../http";
import { emitEvent } from "../realtime";
import { CloudError, cloudDownload, cloudRequest, normalizeCloudUrl } from "./client";
import { applyConfig, ConfigSnapshot } from "./config";
import {
  enqueueDeviceHandhelds,
  enqueueDevicePrinters,
  enqueueInvoice,
  enqueueInvoiceEmail,
  enqueueOnlineOrderRegistered,
  enqueueOrder,
  enqueuePaymentApplied,
  enqueueSnapshot,
  enqueueTable,
} from "./outbox";
import { publishPayment } from "../payments";
import { registerPayment } from "../billing";
import { getSettings, saveSettings } from "../settings";
import { licensedHandhelds } from "../handhelds";
import { printKitchenTickets, printSampleReceipt } from "../printing/service";

const FLUSH_INTERVAL_MS = 10_000;
// Redes de seguridad por si se pierde algún aviso por socket
const CONFIG_POLL_INTERVAL_MS = 5 * 60_000;
const ONLINE_PAYMENTS_POLL_INTERVAL_MS = 60_000;
const BATCH_SIZE = 200;
const OPEN_STATUSES = ["OPEN", "SENT", "SERVED"];

const state = {
  connected: false,
  flushing: false,
  pulling: false,
  pullAgain: false,
  applyingPayments: false,
  applyingOrders: false,
  ordersAgain: false,
};
let socket: Socket | null = null;
let timers: NodeJS.Timeout[] = [];
let kickTimer: NodeJS.Timeout | null = null;

const getLink = () => prisma.cloudLink.findUnique({ where: { id: 1 } });

async function setError(message: string | null) {
  await prisma.cloudLink.updateMany({ where: { id: 1 }, data: { lastError: message } });
}

function describe(e: unknown) {
  if (e instanceof CloudError && e.status === 401) {
    return "La nube ha rechazado este TPV: el dispositivo se ha revocado o la cuenta está desactivada";
  }
  return e instanceof Error ? e.message : String(e);
}

// ---------- Subida de eventos ----------

async function flush() {
  if (state.flushing) return;
  state.flushing = true;
  try {
    const link = await getLink();
    if (!link) return;
    for (;;) {
      const batch = await prisma.outboxEvent.findMany({
        orderBy: [{ at: "asc" }, { createdAt: "asc" }],
        take: BATCH_SIZE,
      });
      if (!batch.length) break;

      const result = await cloudRequest<{ accepted: string[]; rejected: { id: string | null; error: string }[] }>(
        link.cloudUrl,
        "/api/sync/events",
        {
          method: "POST",
          token: link.deviceToken,
          body: {
            events: batch.map((e) => ({ id: e.id, type: e.type, at: e.at.toISOString(), data: JSON.parse(e.data) })),
          },
        },
      );
      for (const r of result.rejected) console.warn(`[nube] evento ${r.id} rechazado: ${r.error}`);

      const processed = [...result.accepted, ...result.rejected.map((r) => r.id).filter((id): id is string => !!id)];
      await prisma.outboxEvent.deleteMany({ where: { id: { in: processed } } });
      await prisma.cloudLink.updateMany({ where: { id: 1 }, data: { lastSyncAt: new Date(), lastError: null } });
      if (!processed.length || batch.length < BATCH_SIZE) break;
    }
  } catch (e) {
    await setError(describe(e));
  } finally {
    state.flushing = false;
  }
}

function kick() {
  if (kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    void flush();
  }, 300);
}

// ---------- Bajada de configuración ----------

async function pullConfig() {
  if (state.pulling) {
    state.pullAgain = true;
    return;
  }
  state.pulling = true;
  try {
    do {
      state.pullAgain = false;
      const link = await getLink();
      if (!link) return;
      const snapshot = await cloudRequest<ConfigSnapshot>(link.cloudUrl, "/api/sync/config", { token: link.deviceToken });
      if (snapshot.version !== link.configVersion) {
        await applyConfig(snapshot);
        emitEvent("config:updated", { version: snapshot.version });
        // Con otro plan o con otros TPV usando comanderos cambia cuáles tienen licencia aquí
        await handheldsChanged();
      }
      // Fuera del «si ha cambiado»: si una descarga falló, se reintenta en la siguiente consulta
      await syncTicketLogo(link);
    } while (state.pullAgain);
  } catch (e) {
    await setError(describe(e));
  } finally {
    state.pulling = false;
  }
}

async function syncTicketLogo(link: { cloudUrl: string; deviceToken: string }) {
  const wanted = (await getSettings()).ticket.logo?.hash ?? null;
  const current = await prisma.ticketLogo.findUnique({ where: { id: 1 }, select: { hash: true } });
  if ((current?.hash ?? null) === wanted) return;
  if (!wanted) {
    await prisma.ticketLogo.deleteMany();
    return;
  }
  const png = await cloudDownload(link.cloudUrl, "/api/sync/ticket-logo", link.deviceToken);
  await prisma.ticketLogo.upsert({ where: { id: 1 }, create: { id: 1, hash: wanted, png }, update: { hash: wanted, png } });
}

/** Espera a tener la configuración (y el logo) al día, p. ej. antes de imprimir un ticket de prueba. */
async function configUpToDate(timeoutMs = 15_000) {
  await pullConfig();
  const start = Date.now();
  while (state.pulling && Date.now() - start < timeoutMs) await new Promise((r) => setTimeout(r, 100));
}

// ---------- Pedidos online para recoger ----------

interface PendingOnlineOrder {
  id: string;
  number: number;
  customerName: string;
  customerPhone: string;
  customerEmail: string;
  notes: string;
  pickupAt: string;
  items: { productId: string; name: string; qty: number; unitCents: number; taxRate: number }[];
  totalCents: number;
  paymentId: string | null;
}

/** Usuario interno al que se asignan los pedidos online (no puede entrar al TPV). */
async function onlineOrdersUserId() {
  const existing = await prisma.user.findFirst({ where: { role: "SYSTEM", cloudId: null } });
  if (existing) return existing.id;
  const created = await prisma.user.create({
    data: { name: "Pedido online", role: "SYSTEM", active: false, pin: crypto.randomBytes(16).toString("hex") },
  });
  return created.id;
}

/**
 * Registra un pedido online: lo reclama en la nube (si hay varios TPV, solo
 * uno se lo queda), crea la comanda, la imprime en cocina/barra, apunta el
 * cobro (que emite la factura e imprime el ticket) y confirma a la nube.
 * Cada paso es repetible: si algo falla a medias, el siguiente intento
 * continúa donde se quedó sin imprimir dos veces.
 */
async function registerOnlineOrder(link: { cloudUrl: string; deviceToken: string }, o: PendingOnlineOrder) {
  let order = await prisma.order.findUnique({ where: { onlineOrderId: o.id } });
  if (!order) {
    try {
      await cloudRequest(link.cloudUrl, `/api/sync/online-orders/${o.id}/claim`, { method: "POST", token: link.deviceToken });
    } catch (e) {
      if (e instanceof CloudError && e.status === 409) return; // otro TPV se lo ha quedado
      throw e;
    }
    let products = await prisma.product.findMany({ where: { cloudId: { in: o.items.map((i) => i.productId) } } });
    if (products.length < new Set(o.items.map((i) => i.productId)).size) {
      // Un producto recién creado en el portal que aún no ha llegado
      await configUpToDate();
      products = await prisma.product.findMany({ where: { cloudId: { in: o.items.map((i) => i.productId) } } });
    }
    const byCloudId = new Map(products.map((p) => [p.cloudId!, p.id]));
    const missing = o.items.find((i) => !byCloudId.has(i.productId));
    if (missing) throw new Error(`Pedido online nº ${o.number}: el producto «${missing.name}» no está en la carta de este TPV`);

    order = await prisma.order.create({
      data: {
        channel: "PICKUP",
        status: "SENT",
        waiterId: await onlineOrdersUserId(),
        onlineOrderId: o.id,
        onlineNumber: o.number,
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        customerEmail: o.customerEmail,
        pickupAt: new Date(o.pickupAt),
        notes: o.notes || null,
        fulfillment: "RECEIVED",
        lines: {
          create: o.items.map((i) => ({
            productId: byCloudId.get(i.productId)!,
            qty: i.qty,
            // El precio que pagó el cliente, aunque la carta haya cambiado después
            unitPrice: i.unitCents / 100,
            taxRate: i.taxRate,
            status: "PENDING",
          })),
        },
      },
    });
    emitEvent("online-order:new", { orderId: order.id, number: o.number });
  }

  // Primero la comanda: la cocina no tiene que esperar a nada más
  const toPrint = await prisma.orderLine.findMany({ where: { orderId: order.id, status: "PENDING" }, select: { id: true } });
  if (toPrint.length) {
    const ids = toPrint.map((l) => l.id);
    await prisma.orderLine.updateMany({ where: { id: { in: ids } }, data: { status: "SENT" } });
    await printKitchenTickets(order.id, ids);
  }

  // El cobro ya está hecho en la nube: se apunta (idempotente) y emite la factura
  if (o.paymentId) {
    const result = await registerPayment(order.id, {
      method: "ONLINE",
      amountCents: o.totalCents,
      email: o.customerEmail,
      onlinePaymentId: o.paymentId,
    });
    if (!result.duplicate) await publishPayment(result);
  }

  await enqueueOnlineOrderRegistered(o.id, order.uuid);
  await orderChanged(order.id);
  emitEvent("online-orders:updated", {});
}

export async function applyOnlineOrders() {
  if (state.applyingOrders) {
    state.ordersAgain = true;
    return;
  }
  state.applyingOrders = true;
  try {
    do {
      state.ordersAgain = false;
      const link = await getLink();
      if (!link) return;
      const pending = await cloudRequest<PendingOnlineOrder[]>(link.cloudUrl, "/api/sync/online-orders", {
        token: link.deviceToken,
      });
      for (const o of pending) {
        try {
          await registerOnlineOrder(link, o);
        } catch (e) {
          console.error("[pedidos online]", o.id, e);
          await setError(describe(e));
        }
      }
    } while (state.ordersAgain);
  } catch (e) {
    await setError(describe(e));
  } finally {
    state.applyingOrders = false;
  }
}

/** Pausar o reanudar los pedidos online desde el TPV (cocina saturada). */
export async function setOnlineOrdersPaused(paused: boolean) {
  const link = await getLink();
  if (!link) throw new HttpError(409, "Este TPV no está vinculado al portal");
  try {
    await cloudRequest(link.cloudUrl, "/api/sync/online-orders/pause", {
      method: "POST",
      token: link.deviceToken,
      body: { paused },
    });
  } catch (e) {
    throw new HttpError(502, describe(e));
  }
  const settings = await getSettings();
  await saveSettings(prisma, { ...settings, onlineOrders: { ...settings.onlineOrders, paused } });
  emitEvent("online-orders:updated", {});
}

// ---------- Pagos del cliente desde su móvil ----------

interface PendingOnlinePayment {
  id: string;
  orderLocalUuid: string;
  amountCents: number;
  email: string | null;
  /** Artículos que eligió el cliente (ids de línea locales) */
  items?: { lineId: number; qty: number }[] | null;
}

async function applyOnlinePayments() {
  if (state.applyingPayments) return;
  state.applyingPayments = true;
  try {
    const link = await getLink();
    if (!link) return;
    const pending = await cloudRequest<PendingOnlinePayment[]>(link.cloudUrl, "/api/sync/online-payments", {
      token: link.deviceToken,
    });
    for (const p of pending) {
      const order = await prisma.order.findUnique({ where: { uuid: p.orderLocalUuid } });
      if (!order) {
        await enqueuePaymentApplied({
          onlinePaymentId: p.id,
          result: "ORDER_NOT_FOUND",
          refundCents: p.amountCents,
          localPaymentUuid: null,
        });
        continue;
      }
      const result = await registerPayment(order.id, {
        method: "ONLINE",
        amountCents: p.amountCents,
        email: p.email,
        onlinePaymentId: p.id,
        items: p.items?.length ? p.items : undefined,
      });
      if (!result.duplicate) await publishPayment(result);
      const payment = await prisma.payment.findUniqueOrThrow({ where: { id: result.paymentId } });
      await enqueuePaymentApplied({
        onlinePaymentId: p.id,
        result: result.refundCents > 0 ? "REFUND_REQUIRED" : "APPLIED",
        refundCents: result.refundCents,
        localPaymentUuid: payment.uuid,
      });
      emitEvent("payment:online", {
        orderId: order.id,
        tableId: order.tableId,
        amountCents: p.amountCents - result.refundCents,
        refundCents: result.refundCents,
      });
    }
    if (pending.length) kick();
  } catch (e) {
    await setError(describe(e));
  } finally {
    state.applyingPayments = false;
  }
}

// ---------- Ciclo de vida ----------

async function onConnected() {
  await setError(null);
  await pullConfig();
  await applyOnlinePayments();
  await applyOnlineOrders();
  await enqueueSnapshot();
  await handheldsChanged();
  await flush();
}

export async function startSync() {
  stopSync();
  const link = await getLink();
  if (!link) return;

  socket = io(`${link.cloudUrl}/device`, {
    auth: { token: link.deviceToken },
    transports: ["websocket"],
    reconnectionDelayMax: 30_000,
  });
  socket.on("connect", () => {
    state.connected = true;
    void onConnected();
  });
  socket.on("disconnect", () => {
    state.connected = false;
  });
  socket.on("connect_error", (err) => {
    state.connected = false;
    void setError(
      err.message === "unauthorized"
        ? "La nube ha rechazado este TPV: el dispositivo se ha revocado o la cuenta está desactivada"
        : "Sin conexión con la nube (el TPV sigue funcionando y sincronizará al volver)",
    );
  });
  socket.on("config:updated", () => void pullConfig());
  socket.on("payments:pending", () => void applyOnlinePayments());
  socket.on("online-orders:pending", () => void applyOnlineOrders());
  // Desde el portal, al ajustar el diseño del ticket
  socket.on("print:sample-receipt", async (_payload: unknown, ack?: (r: unknown) => void) => {
    try {
      await configUpToDate();
      ack?.(await printSampleReceipt());
    } catch (e) {
      ack?.({ ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  });

  timers = [
    setInterval(() => void flush(), FLUSH_INTERVAL_MS),
    setInterval(() => void pullConfig(), CONFIG_POLL_INTERVAL_MS),
    setInterval(() => void applyOnlinePayments(), ONLINE_PAYMENTS_POLL_INTERVAL_MS),
    // Red de seguridad por si se pierde el aviso: la nube devuelve el dinero si
    // ningún TPV recoge un pedido en 5 minutos
    setInterval(() => void applyOnlineOrders(), ONLINE_PAYMENTS_POLL_INTERVAL_MS),
  ];
}

export function stopSync() {
  socket?.disconnect();
  socket = null;
  state.connected = false;
  timers.forEach(clearInterval);
  timers = [];
}

// ---------- Llamadas desde las rutas del TPV ----------
// Nunca deben romper la operación del TPV: si algo falla se registra y el
// TPV sigue.

export async function tableChanged(tableId: number) {
  try {
    if (!(await getLink())) return;
    if (await enqueueTable(tableId)) kick();
  } catch (e) {
    console.error("[nube] no se pudo encolar la mesa", e);
  }
}

export async function orderChanged(orderId: number) {
  try {
    if (!(await getLink())) return;
    if (await enqueueOrder(orderId)) kick();
  } catch (e) {
    console.error("[nube] no se pudo encolar la comanda", e);
  }
}

export async function invoiceIssued(invoiceId: number) {
  try {
    if (!(await getLink())) return;
    await enqueueInvoice(invoiceId);
    kick();
  } catch (e) {
    console.error("[nube] no se pudo encolar la factura", e);
  }
}

/** Devuelve false si no hay nube: sin ella no se puede enviar el email. */
export async function invoiceEmailRequested(invoiceUuid: string, email: string) {
  if (!(await getLink())) return false;
  await enqueueInvoiceEmail(invoiceUuid, email);
  kick();
  return true;
}

export async function devicePrintersChanged(names: string[]) {
  try {
    if (!(await getLink())) return;
    await enqueueDevicePrinters(names);
    kick();
  } catch (e) {
    console.error("[nube] no se pudieron enviar las impresoras del sistema", e);
  }
}

// Lo último que se informó a la nube: solo se reenvía si cambia (cada informe
// hace que la nube avise a todos los TPV del restaurante).
let lastHandheldsReport: string | null = null;

/** Informa a la nube de los comanderos con licencia en este TPV, si han cambiado. */
export async function handheldsChanged() {
  try {
    if (!(await getLink())) return;
    const licensed = await licensedHandhelds();
    const signature = JSON.stringify(licensed.map((h) => [h.id, h.name, h.platform]));
    if (signature === lastHandheldsReport) return;
    lastHandheldsReport = signature;
    await enqueueDeviceHandhelds(
      licensed.map((h) => ({ id: String(h.id), name: h.name, platform: h.platform, lastSeenAt: h.lastSeenAt.toISOString() })),
    );
    kick();
  } catch (e) {
    console.error("[nube] no se pudieron enviar los comanderos", e);
  }
}

// ---------- Vinculación ----------

export async function cloudStatus() {
  const link = await getLink();
  if (!link) return { linked: false as const };
  return {
    linked: true as const,
    cloudUrl: link.cloudUrl,
    tenantName: link.tenantName,
    deviceName: link.deviceName,
    connected: state.connected,
    configVersion: link.configVersion,
    lastConfigAt: link.lastConfigAt,
    lastSyncAt: link.lastSyncAt,
    lastError: link.lastError,
    pendingEvents: await prisma.outboxEvent.count(),
  };
}

function toHttpError(e: unknown): never {
  if (e instanceof CloudError) {
    if (e.status === 0) throw new HttpError(503, e.message);
    if (e.status === 401) throw new HttpError(401, "Usuario o contraseña incorrectos");
    if (e.status === 400) throw new HttpError(400, e.message);
    throw new HttpError(502, e.message);
  }
  throw e;
}

export async function linkToCloud(input: { cloudUrl: string; username: string; password: string; deviceName: string }) {
  if (await getLink()) throw new HttpError(409, "Este TPV ya está vinculado. Desvincúlalo antes de vincularlo a otra cuenta.");
  if (await prisma.order.count({ where: { status: { in: OPEN_STATUSES } } })) {
    throw new HttpError(
      409,
      "Cobra o cierra todas las mesas abiertas antes de vincular: la carta, las mesas y el personal se sustituirán por los del portal.",
    );
  }

  let cloudUrl: string;
  let registration: { deviceId: string; deviceToken: string; tenant: { id: string; name: string; username: string } };
  try {
    cloudUrl = normalizeCloudUrl(input.cloudUrl);
    registration = await cloudRequest(cloudUrl, "/api/sync/register", {
      method: "POST",
      body: { username: input.username, password: input.password, deviceName: input.deviceName },
    });
  } catch (e) {
    toHttpError(e);
  }

  await prisma.outboxEvent.deleteMany();
  await prisma.cloudLink.create({
    data: {
      id: 1,
      cloudUrl,
      deviceToken: registration.deviceToken,
      deviceId: registration.deviceId,
      deviceName: input.deviceName,
      tenantId: registration.tenant.id,
      tenantName: registration.tenant.name,
      username: registration.tenant.username,
    },
  });
  await pullConfig();
  await startSync();
  return cloudStatus();
}

export async function unlinkFromCloud(password: string) {
  const link = await getLink();
  if (!link) throw new HttpError(409, "Este TPV no está vinculado");

  // Desvincular exige la contraseña del restaurante: cualquiera en la WiFi
  // del local puede llegar a este servidor.
  let portalToken: string;
  try {
    ({ token: portalToken } = await cloudRequest<{ token: string }>(link.cloudUrl, "/api/auth/login", {
      method: "POST",
      body: { username: link.username, password },
    }));
  } catch (e) {
    if (e instanceof CloudError && e.status === 0) {
      throw new HttpError(503, "Sin conexión con la nube: no se puede comprobar la contraseña");
    }
    if (e instanceof CloudError && e.status === 401) throw new HttpError(401, "Contraseña incorrecta");
    toHttpError(e);
  }

  await flush();
  // Un registro VERI*FACTU generado tiene que llegar a la AEAT: no se puede
  // descartar desvinculando.
  if (await prisma.outboxEvent.count({ where: { type: "invoice.issued" } })) {
    throw new HttpError(409, "Hay facturas pendientes de enviar a la nube. Espera a que se sincronicen y vuelve a intentarlo.");
  }
  await cloudRequest(link.cloudUrl, `/api/portal/devices/${link.deviceId}`, { method: "DELETE", token: portalToken }).catch(
    () => {},
  );
  stopSync();
  await prisma.outboxEvent.deleteMany();
  await prisma.cloudLink.delete({ where: { id: 1 } });
  // Sin nube no hay quien remita los registros a la AEAT
  const settings = await getSettings();
  // …ni plan que consultar: los comanderos pasan al modo de prueba
  await saveSettings(prisma, { ...settings, verifactu: { ...settings.verifactu, enabled: false }, modules: null });
  lastHandheldsReport = null;
}

export async function syncNow() {
  await pullConfig();
  await applyOnlinePayments();
  await flush();
  return cloudStatus();
}
