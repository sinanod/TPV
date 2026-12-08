import { createServer, Server } from "http";
import { AddressInfo } from "net";
import request from "supertest";
import { io as ioClient, Socket } from "socket.io-client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp, frameAncestorsFor } from "../src/app";
import { prisma } from "../src/db";
import { hashPassword } from "../src/auth";
import { initRealtime } from "../src/realtime";
import { madridTime, orderingWindow } from "../src/lib/hours";
import { runOnlineOrderTimeouts } from "../src/onlineOrders/service";
import { ALL_MODULES } from "./fixtures";

const app = createApp();
let server: Server;
let base: string;
let portal: string;
let device: string;
let device2: string;
let tpv: Socket;
const tpvEvents: string[] = [];
const products: Record<string, string> = {};

// Jueves 12/11/2026 a las 13:05 en Madrid (UTC+1)
const NOW = new Date("2026-11-12T12:05:00Z");
const HOURS = Object.fromEntries(
  ["1", "2", "3", "4", "5", "6", "7"].map((d) => [
    d,
    [
      ["12:30", "16:00"],
      ["20:00", "23:30"],
    ],
  ]),
);

const auth = () => ({ Authorization: `Bearer ${portal}` });
const asDevice = (token = device) => ({ Authorization: `Bearer ${token}` });
const menu = () => request(app).get("/api/public/r/bar-online");
const order = (body: Record<string, unknown>) =>
  request(app)
    .post("/api/public/r/bar-online/orders")
    .send({ name: "Lucía Pérez", phone: "600 123 456", email: "Lucia@Example.com", ...body });

async function register(name: string) {
  const res = await request(app)
    .post("/api/sync/register")
    .send({ username: "baronline", password: "contraseña-segura", deviceName: name });
  return res.body.deviceToken as string;
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const tenant = await prisma.tenant.create({
    data: {
      name: "Bar Online",
      username: "baronline",
      slug: "bar-online",
      passwordHash: await hashPassword("contraseña-segura"),
      modules: ALL_MODULES,
      settings: { create: { tradeName: "Bar Online", address: "C/ Mayor 1", phone: "910 000 000" } },
    },
  });
  const comida = await prisma.category.create({ data: { tenantId: tenant.id, name: "Comida" } });
  const bebidas = await prisma.category.create({ data: { tenantId: tenant.id, name: "Bebidas" } });
  products.bravas = (
    await prisma.product.create({
      data: { tenantId: tenant.id, categoryId: comida.id, name: "Bravas", price: 6.5, onlineAvailable: true, allergens: ["huevos"] },
    })
  ).id;
  products.agua = (
    await prisma.product.create({
      data: { tenantId: tenant.id, categoryId: bebidas.id, name: "Agua", price: 1.5, onlineAvailable: true, allergens: [] },
    })
  ).id;
  // Sin alérgenos declarados: no puede salir en la carta online
  products.secreto = (
    await prisma.product.create({ data: { tenantId: tenant.id, categoryId: comida.id, name: "Plato secreto", price: 9, onlineAvailable: true } })
  ).id;
  products.banquete = (
    await prisma.product.create({
      data: { tenantId: tenant.id, categoryId: comida.id, name: "Banquete", price: 2000, onlineAvailable: true, allergens: [] },
    })
  ).id;

  portal = (await request(app).post("/api/auth/login").send({ username: "baronline", password: "contraseña-segura" })).body.token;
  device = await register("PC barra");
  device2 = await register("PC cocina");

  server = createServer(app);
  initRealtime(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  tpv?.disconnect();
  server.close();
  vi.useRealTimers();
  await prisma.$disconnect();
});

describe("horario y horas de recogida (hora de Madrid)", () => {
  it("solo se pide con el tramo abierto, y se recoge dentro de él tras el tiempo de preparación", () => {
    const w = orderingWindow(HOURS as never, 20, NOW);
    expect(w.open).toBe(true);
    // 13:05 + 20 min = 13:25 → primera hora 13:30, última 16:00 (hora de invierno: UTC+1)
    expect(w.slots[0].toISOString()).toBe("2026-11-12T12:30:00.000Z");
    expect(w.slots.at(-1)!.toISOString()).toBe("2026-11-12T15:00:00.000Z");

    const between = orderingWindow(HOURS as never, 20, new Date("2026-11-12T16:30:00Z"));
    expect(between).toMatchObject({ open: false, nextOpening: "20:00", slots: [] });

    // En verano Madrid es UTC+2
    const summer = orderingWindow(HOURS as never, 20, new Date("2026-07-01T11:05:00Z"));
    expect(summer.slots[0].toISOString()).toBe("2026-07-01T11:30:00.000Z");
    // El día del cambio de hora
    expect(madridTime(new Date("2026-03-29T12:00:00Z"), 13 * 60).toISOString()).toBe("2026-03-29T11:00:00.000Z");
  });

  it("valida el horario al guardarlo", async () => {
    const res = await request(app)
      .put("/api/portal/settings/online-orders")
      .set(auth())
      .send({ enabled: true, prepMinutes: 20, hours: { "1": [["16:00", "12:00"]] } });
    expect(res.status).toBe(400);
  });
});

describe("carta online y pedidos para recoger", () => {
  it("no se puede vender online un producto sin declarar sus alérgenos", async () => {
    const res = await request(app).patch(`/api/portal/products/${products.secreto}`).set(auth()).send({ price: 9.5 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/alérgenos/);
    const ok = await request(app).patch(`/api/portal/products/${products.secreto}`).set(auth()).send({ onlineAvailable: false });
    expect(ok.status).toBe(200);
    await prisma.product.update({ where: { id: products.secreto }, data: { onlineAvailable: true } });
  });

  it("cerrado mientras no se activa, y no disponible si no hay ningún TPV conectado", async () => {
    expect((await menu()).body.ordering).toMatchObject({ accepting: false, reason: "Este restaurante no acepta pedidos online" });

    const res = await request(app)
      .put("/api/portal/settings/online-orders")
      .set(auth())
      .send({ enabled: true, prepMinutes: 20, hours: HOURS, pickupNote: "Pasa por la barra" });
    expect(res.status).toBe(200);
    expect(res.body.onlineOrders).toMatchObject({ enabled: true, slug: "bar-online", accepting: false });
    expect(res.body.onlineOrders.embedCode).toContain("/r/bar-online?embed=1");

    const m = await menu();
    expect(m.body.ordering.reason).toMatch(/no están disponibles/);
    expect((await order({ items: [{ productId: products.agua, qty: 1 }], pickupAt: "2026-11-12T12:30:00Z" })).status).toBe(409);
  });

  it("con el TPV conectado: carta con alérgenos y horas de recogida", async () => {
    tpv = ioClient(`${base}/device`, { auth: { token: device }, transports: ["websocket"] });
    tpv.onAny((event) => tpvEvents.push(event));
    await new Promise<void>((r) => tpv.on("connect", () => r()));

    const m = await menu();
    expect(m.body.ordering.accepting).toBe(true);
    expect(m.body.ordering.slots[0]).toBe("2026-11-12T12:30:00.000Z");
    expect(m.body.restaurant).toMatchObject({ name: "Bar Online", phone: "910 000 000", pickupNote: "Pasa por la barra" });
    const names = m.body.menu.flatMap((c: { products: { name: string }[] }) => c.products.map((p) => p.name));
    expect(names).toEqual(expect.arrayContaining(["Bravas", "Agua"]));
    expect(names).not.toContain("Plato secreto");
    const bravas = m.body.menu.flatMap((c: { products: { name: string }[] }) => c.products).find((p: { name: string }) => p.name === "Bravas");
    expect(bravas).toMatchObject({ priceCents: 650, allergens: ["huevos"] });
  });

  let tracking: string;
  let orderId: string;

  it("el importe sale de la carta, y la hora tiene que ser una de las ofrecidas", async () => {
    expect((await order({ items: [{ productId: products.agua, qty: 1 }], pickupAt: "2026-11-12T12:10:00Z" })).status).toBe(409);
    // Ni una hora que no sea de 15 en 15
    expect((await order({ items: [{ productId: products.agua, qty: 1 }], pickupAt: "2026-11-12T12:37:00Z" })).status).toBe(409);
    expect((await order({ items: [{ productId: products.secreto, qty: 1 }], pickupAt: "2026-11-12T12:30:00Z" })).status).toBe(409);
    expect((await order({ items: [{ productId: products.banquete, qty: 2 }], pickupAt: "2026-11-12T12:30:00Z" })).body.error).toMatch(
      /3\.000/,
    );

    const res = await order({
      items: [
        { productId: products.bravas, qty: 2 },
        { productId: products.agua, qty: 1 },
      ],
      notes: "Sin picante, por favor",
      pickupAt: "2026-11-12T12:45:00Z",
      totalCents: 1, // se ignora
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ number: 1, totalCents: 1450 });
    tracking = res.body.orderToken;
    const created = await prisma.onlineOrder.findUniqueOrThrow({ where: { token: tracking }, include: { payment: true } });
    orderId = created.id;
    expect(res.body.redirectUrl).toBe(`/pago-demo/${created.payment!.id}`);

    // Sin pagar no llega al TPV
    expect((await request(app).get("/api/sync/online-orders").set(asDevice())).body).toEqual([]);
    const payment = await request(app).get(`/api/public/payments/${created.payment!.id}`);
    expect(payment.body).toMatchObject({ order: { number: 1, token: tracking }, returnUrl: `/pedido/${tracking}`, table: null });
  });

  it("al pagarse avisa al TPV; uno solo lo reclama y queda aceptado", async () => {
    const created = await prisma.onlineOrder.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
    await request(app).post(`/api/public/payments/${created.payment!.id}/demo/confirm`).expect(200);
    await vi.waitFor(() => expect(tpvEvents).toContain("online-orders:pending"));

    const feed = await request(app).get("/api/sync/online-orders").set(asDevice());
    expect(feed.body).toEqual([
      expect.objectContaining({
        id: orderId,
        number: 1,
        customerName: "Lucía Pérez",
        customerEmail: "lucia@example.com",
        notes: "Sin picante, por favor",
        totalCents: 1450,
        items: [
          expect.objectContaining({ productId: products.bravas, qty: 2, unitCents: 650 }),
          expect.objectContaining({ productId: products.agua, qty: 1, unitCents: 150 }),
        ],
      }),
    ]);
    // Los cobros de pedidos no se mezclan con los de las cuentas en mesa
    expect((await request(app).get("/api/sync/online-payments").set(asDevice())).body).toEqual([]);

    expect((await request(app).post(`/api/sync/online-orders/${orderId}/claim`).set(asDevice())).status).toBe(200);
    expect((await request(app).post(`/api/sync/online-orders/${orderId}/claim`).set(asDevice(device2))).status).toBe(409);
    // Reintento del mismo TPV (p. ej. se cortó la conexión): vale
    expect((await request(app).post(`/api/sync/online-orders/${orderId}/claim`).set(asDevice())).status).toBe(200);

    const confirmed = await prisma.emailMessage.findMany({ where: { onlineOrderId: orderId } });
    expect(confirmed.map((e) => [e.kind, e.to])).toEqual([["ORDER_CONFIRMED", "lucia@example.com"]]);
    expect((await request(app).get(`/api/public/orders/${tracking}`)).body).toMatchObject({ status: "ACCEPTED", number: 1 });

    // Hasta que el TPV confirma que creó la comanda, se le vuelve a ofrecer a él (y solo a él)
    expect((await request(app).get("/api/sync/online-orders").set(asDevice())).body).toHaveLength(1);
    expect((await request(app).get("/api/sync/online-orders").set(asDevice(device2))).body).toEqual([]);
    await request(app)
      .post("/api/sync/events")
      .set(asDevice())
      .send({ events: [{ id: "e1", type: "online-order.registered", at: new Date().toISOString(), data: { onlineOrderId: orderId, localOrderUuid: "local-1" } }] })
      .expect(200);
    expect((await request(app).get("/api/sync/online-orders").set(asDevice())).body).toEqual([]);
  });

  it("listo avisa al cliente; si el restaurante lo cancela, se devuelve el dinero", async () => {
    const statusEvent = (id: string, status: string, reason?: string) =>
      request(app)
        .post("/api/sync/events")
        .set(asDevice())
        .send({ events: [{ id, type: "online-order.status", at: new Date().toISOString(), data: { onlineOrderId: orderId, status, reason } }] });

    await statusEvent("e2", "READY").expect(200);
    expect((await prisma.onlineOrder.findUniqueOrThrow({ where: { id: orderId } })).status).toBe("READY");
    await statusEvent("e3", "CANCELLED", "Se nos han acabado las bravas").expect(200);

    const o = await prisma.onlineOrder.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
    expect(o).toMatchObject({ status: "CANCELLED", refundStatus: "DONE", cancelReason: "Se nos han acabado las bravas" });
    expect(o.payment).toMatchObject({ refundCents: 1450 });
    expect(o.payment!.refundedAt).not.toBeNull();
    const kinds = (await prisma.emailMessage.findMany({ where: { onlineOrderId: orderId } })).map((e) => e.kind).sort();
    expect(kinds).toEqual(["ORDER_CANCELLED", "ORDER_CONFIRMED", "ORDER_READY"]);

    // Un estado que ya no aplica (recogido tras cancelar) se ignora
    await statusEvent("e4", "PICKED_UP").expect(200);
    expect((await request(app).get(`/api/public/orders/${tracking}`)).body).toMatchObject({ status: "CANCELLED", refundStatus: "DONE" });
  });

  it("si ningún TPV lo recoge a tiempo se devuelve; los no pagados caducan", async () => {
    const paid = await order({ items: [{ productId: products.agua, qty: 2 }], pickupAt: "2026-11-12T12:30:00Z" });
    const unpaid = await order({ items: [{ productId: products.agua, qty: 1 }], pickupAt: "2026-11-12T12:30:00Z" });
    const p = await prisma.onlineOrder.findUniqueOrThrow({ where: { token: paid.body.orderToken }, include: { payment: true } });
    await request(app).post(`/api/public/payments/${p.payment!.id}/demo/confirm`).expect(200);

    await runOnlineOrderTimeouts(new Date(Date.now() + 6 * 60_000));
    expect(await prisma.onlineOrder.findUniqueOrThrow({ where: { id: p.id } })).toMatchObject({ status: "FAILED", refundStatus: "DONE" });
    // Ya no se puede reclamar
    expect((await request(app).post(`/api/sync/online-orders/${p.id}/claim`).set(asDevice())).status).toBe(409);

    // createdAt lo pone la base de datos con su reloj real, no el simulado del
    // test: una fecha muy lejana sirve sea cual sea el día en que se ejecute
    await runOnlineOrderTimeouts(new Date("2100-01-01T00:00:00Z"));
    expect((await prisma.onlineOrder.findUniqueOrThrow({ where: { token: unpaid.body.orderToken } })).status).toBe("EXPIRED");

    const list = await request(app).get("/api/portal/online-orders").set(auth());
    expect(list.body.map((o: { number: number; status: string }) => [o.number, o.status])).toEqual([
      [2, "FAILED"],
      [1, "CANCELLED"],
    ]);
  });

  it("se puede pausar desde el TPV", async () => {
    await request(app).post("/api/sync/online-orders/pause").set(asDevice()).send({ paused: true }).expect(200);
    expect((await menu()).body.ordering).toMatchObject({ accepting: false });
    const snapshot = await request(app).get("/api/sync/config").set(asDevice());
    expect(snapshot.body.settings.onlineOrders).toEqual({ enabled: true, paused: true });
    await request(app).post("/api/sync/online-orders/pause").set(asDevice()).send({ paused: false }).expect(200);
  });
});

describe("web pública", () => {
  it("la carta se puede incrustar en otra web; el resto del portal no", async () => {
    expect(frameAncestorsFor("/r/bar-online")).toBe("*");
    expect(frameAncestorsFor("/")).toBe("'self'");
    expect(frameAncestorsFor("/pedido/abc")).toBe("'self'");
    const api = await request(app).get("/api/public/r/bar-online");
    expect(api.headers["content-security-policy"]).toContain("frame-ancestors 'self'");
    expect(api.headers["x-frame-options"]).toBeUndefined();
  });

  it("fotos de producto: solo imágenes, servidas con caché larga", async () => {
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
      "base64",
    );
    const bad = await request(app)
      .put(`/api/portal/products/${products.bravas}/image`)
      .set(auth())
      .send({ dataBase64: Buffer.from("<script>alert(1)</script>").toString("base64") });
    expect(bad.status).toBe(400);
    const ok = await request(app)
      .put(`/api/portal/products/${products.bravas}/image`)
      .set(auth())
      .send({ dataBase64: png.toString("base64") });
    expect(ok.status).toBe(200);
    const img = await request(app).get(ok.body.imageUrl);
    expect(img.headers["content-type"]).toBe("image/png");
    expect(img.headers["cache-control"]).toContain("immutable");
    const m = await menu();
    const bravas = m.body.menu.flatMap((c: { products: { name: string }[] }) => c.products).find((p: { name: string }) => p.name === "Bravas");
    expect(bravas.imageUrl).toBe(ok.body.imageUrl);
  });
});
