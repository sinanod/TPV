import { randomUUID } from "crypto";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { hashPassword } from "../src/auth";

const app = createApp();
const PASSWORD = "contraseña-segura";

async function tenantWith(username: string, modules: Record<string, number>) {
  const tenant = await prisma.tenant.create({
    data: {
      name: `Bar ${username}`,
      username,
      slug: username,
      passwordHash: await hashPassword(PASSWORD),
      settings: { create: { onlinePaymentsEnabled: true, onlineOrdersEnabled: true } },
      modules: { create: Object.entries(modules).map(([module, quantity]) => ({ module, quantity })) },
    },
  });
  const zone = await prisma.zone.create({ data: { tenantId: tenant.id, name: "Sala" } });
  const table = await prisma.diningTable.create({ data: { tenantId: tenant.id, zoneId: zone.id, number: 1 } });
  return { tenant, table };
}

const register = (username: string, deviceName = "PC") =>
  request(app).post("/api/sync/register").send({ username, password: PASSWORD, deviceName });

async function portalToken(username: string, password = PASSWORD) {
  const res = await request(app).post("/api/auth/login").send({ username, password });
  expect(res.status).toBe(200);
  return res.body.token as string;
}

describe("servicios contratados", () => {
  it("no deja vincular más TPV de los contratados", async () => {
    await tenantWith("mod-tpv", { tpv: 2 });
    expect((await register("mod-tpv", "Barra")).status).toBe(201);
    expect((await register("mod-tpv", "Terraza")).status).toBe(201);
    const third = await register("mod-tpv", "Cocina");
    expect(third.status).toBe(409);
    expect(third.body.error).toMatch(/contratados 2/);
  });

  it("sin el TPV contratado no se puede vincular ninguno", async () => {
    await tenantWith("mod-sin-tpv", {});
    expect((await register("mod-sin-tpv")).status).toBe(403);
  });

  it("sin «Pedidos online» la carta no acepta pedidos y no se puede activar", async () => {
    await tenantWith("mod-sin-pedidos", { tpv: 1 });
    const menu = await request(app).get("/api/public/r/mod-sin-pedidos");
    expect(menu.status).toBe(200);
    expect(menu.body.ordering.accepting).toBe(false);
    expect(menu.body.ordering.reason).toBe("Este restaurante no acepta pedidos online");
    const token = await portalToken("mod-sin-pedidos");
    const res = await request(app)
      .put("/api/portal/settings/online-orders")
      .set("Authorization", `Bearer ${token}`)
      .send({ enabled: false, paused: false, prepMinutes: 20, hours: {}, pickupNote: "" });
    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Mi plan/);
  });

  it("sin «Pago en mesa» el QR solo muestra la cuenta", async () => {
    const { table } = await tenantWith("mod-sin-qr", { tpv: 1 });
    const bill = await request(app).get(`/api/public/tables/${table.qrToken}`);
    expect(bill.status).toBe(200);
    expect(bill.body.onlinePayments.enabled).toBe(false);
    const pay = await request(app).post(`/api/public/tables/${table.qrToken}/payments`).send({ amount: 5 });
    expect(pay.status).toBeGreaterThanOrEqual(400);

    const token = await portalToken("mod-sin-qr");
    const res = await request(app)
      .put("/api/portal/settings/online-payments")
      .set("Authorization", `Bearer ${token}`)
      .send({ enabled: true });
    expect(res.status).toBe(403);
  });

  it("los comanderos contratados se reparten entre los TPV del restaurante", async () => {
    await tenantWith("mod-comandero", { tpv: 2, comandero: 3 });
    const a = (await register("mod-comandero", "Barra")).body.deviceToken as string;
    const b = (await register("mod-comandero", "Terraza")).body.deviceToken as string;
    const config = async (t: string) =>
      (await request(app).get("/api/sync/config").set("Authorization", `Bearer ${t}`)).body.settings.modules;
    expect((await config(b)).comandero).toEqual({ enabled: true, quantity: 3, availableForThisDevice: 3 });

    const before = (await request(app).get("/api/sync/config").set("Authorization", `Bearer ${b}`)).body.version;
    const res = await request(app)
      .post("/api/sync/events")
      .set("Authorization", `Bearer ${a}`)
      .send({
        events: [
          {
            id: randomUUID(),
            type: "device.handhelds",
            at: new Date().toISOString(),
            data: {
              handhelds: [
                { id: "h1", name: "Pixel de Ana", platform: "android", lastSeenAt: null },
                { id: "h2", name: "iPhone de Luis", platform: "ios", lastSeenAt: null },
              ],
            },
          },
        ],
      });
    expect(res.status).toBe(200);
    // Al TPV de la terraza le queda uno; al de la barra, los suyos
    const afterB = await request(app).get("/api/sync/config").set("Authorization", `Bearer ${b}`);
    expect(afterB.body.version).toBeGreaterThan(before);
    expect(afterB.body.settings.modules.comandero.availableForThisDevice).toBe(1);
    expect((await config(a)).comandero.availableForThisDevice).toBe(3);
  });

  it("«Mi plan» muestra los servicios y el uso", async () => {
    await tenantWith("mod-plan", { tpv: 1, pedidos_online: 1 });
    await register("mod-plan");
    const token = await portalToken("mod-plan");
    const res = await request(app).get("/api/portal/plan").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.modules.tpv).toMatchObject({ active: true, quantity: 1 });
    expect(res.body.modules.pedidos_online.active).toBe(true);
    expect(res.body.modules.comandero.active).toBe(false);
    expect(res.body.usage).toEqual({ tpv: 1, comandero: 0 });
    expect(res.body.catalog.map((m: { code: string }) => m.code)).toEqual(["tpv", "comandero", "pedidos_online", "pago_mesa"]);
    const settings = await request(app).get("/api/portal/settings").set("Authorization", `Bearer ${token}`);
    expect(settings.body.modules.pago_mesa.active).toBe(false);
  });
});

describe("panel del operador", () => {
  let token: string;

  beforeAll(async () => {
    await prisma.operator.create({
      data: { username: "operador", name: "Operadora", passwordHash: await hashPassword("operador-segura-1") },
    });
    const res = await request(app).post("/api/operator/login").send({ username: "operador", password: "operador-segura-1" });
    expect(res.status).toBe(200);
    token = res.body.token;
  });

  const op = () => ({ Authorization: `Bearer ${token}` });

  it("no admite el token de un restaurante ni contraseñas incorrectas", async () => {
    await tenantWith("op-intruso", { tpv: 1 });
    const tenantToken = await portalToken("op-intruso");
    expect((await request(app).get("/api/operator/tenants").set("Authorization", `Bearer ${tenantToken}`)).status).toBe(401);
    expect((await request(app).post("/api/operator/login").send({ username: "operador", password: "mal" })).status).toBe(401);
    // Ni al revés: el token del operador no abre el portal de un restaurante
    expect((await request(app).get("/api/portal/overview").set(op())).status).toBe(401);
  });

  it("da de alta un restaurante con su plan y la contraseña se ve una sola vez", async () => {
    const res = await request(app)
      .post("/api/operator/tenants")
      .set(op())
      .send({ name: "Casa Lola", username: "casalola", plan: { tpv: 1, comandero: 4, pedidos_online: 1 } });
    expect(res.status).toBe(201);
    expect(res.body.password).toHaveLength(14);
    expect((await portalToken("casalola", res.body.password)).length).toBeGreaterThan(10);

    const detail = await request(app).get(`/api/operator/tenants/${res.body.id}`).set(op());
    expect(detail.body.modules.comandero).toMatchObject({ active: true, quantity: 4 });
    expect(detail.body.modules.pago_mesa.active).toBe(false);
    expect(detail.body.audit[0]).toMatchObject({ action: "tenant.create", operator: "Operadora" });
    expect(JSON.stringify(detail.body)).not.toContain(res.body.password);

    const dup = await request(app).post("/api/operator/tenants").set(op()).send({ name: "Otra", username: "casalola" });
    expect(dup.status).toBe(409);
    const noTpv = await request(app).post("/api/operator/tenants").set(op()).send({ name: "X", username: "sintpv", plan: { comandero: 1 } });
    expect(noTpv.status).toBe(400);
  });

  it("cambia los servicios, avisa a los TPV y lo deja en el registro", async () => {
    const { tenant } = await tenantWith("op-plan", { tpv: 1 });
    const device = (await register("op-plan")).body.deviceToken as string;
    const before = (await request(app).get("/api/sync/config").set("Authorization", `Bearer ${device}`)).body;
    expect(before.settings.modules.comandero.enabled).toBe(false);

    const res = await request(app)
      .put(`/api/operator/tenants/${tenant.id}/modules`)
      .set(op())
      .send({ modules: { tpv: 2, comandero: 5, pago_mesa: 1 } });
    expect(res.status).toBe(200);
    expect(res.body.modules.tpv.quantity).toBe(2);
    expect(res.body.audit[0].action).toBe("modules.update");
    expect(res.body.audit[0].detail.changes).toContainEqual({ module: "comandero", from: 0, to: 5 });

    const after = (await request(app).get("/api/sync/config").set("Authorization", `Bearer ${device}`)).body;
    expect(after.version).toBeGreaterThan(before.version);
    expect(after.settings.modules).toMatchObject({ comandero: { enabled: true, quantity: 5 }, pagoMesa: true, pedidosOnline: false });

    const noBase = await request(app).put(`/api/operator/tenants/${tenant.id}/modules`).set(op()).send({ modules: { comandero: 5 } });
    expect(noBase.status).toBe(400);
  });

  it("avisa cuando hay más uso del contratado", async () => {
    const { tenant } = await tenantWith("op-exceso", { tpv: 2 });
    await register("op-exceso", "A");
    await register("op-exceso", "B");
    await request(app).put(`/api/operator/tenants/${tenant.id}/modules`).set(op()).send({ modules: { tpv: 1 } });
    const list = await request(app).get("/api/operator/tenants").set(op());
    const row = list.body.find((t: { username: string }) => t.username === "op-exceso");
    expect(row.usage.tpv).toBe(2);
    expect(row.warnings[0]).toMatch(/2 TPV vinculados y 1 contratados/);
  });

  it("suspende y reactiva un restaurante, y le genera contraseña nueva", async () => {
    const { tenant } = await tenantWith("op-suspender", { tpv: 1 });
    const device = (await register("op-suspender")).body.deviceToken as string;
    await request(app).put(`/api/operator/tenants/${tenant.id}/active`).set(op()).send({ active: false }).expect(200);
    expect((await request(app).post("/api/auth/login").send({ username: "op-suspender", password: PASSWORD })).status).toBe(401);
    expect((await request(app).get("/api/sync/config").set("Authorization", `Bearer ${device}`)).status).toBe(401);

    await request(app).put(`/api/operator/tenants/${tenant.id}/active`).set(op()).send({ active: true }).expect(200);
    const reset = await request(app).post(`/api/operator/tenants/${tenant.id}/reset-password`).set(op());
    expect(reset.status).toBe(200);
    expect((await request(app).post("/api/auth/login").send({ username: "op-suspender", password: PASSWORD })).status).toBe(401);
    await portalToken("op-suspender", reset.body.password);
    // El TPV vinculado sigue funcionando con su token
    expect((await request(app).get("/api/sync/config").set("Authorization", `Bearer ${device}`)).status).toBe(200);

    const audit = await request(app).get("/api/operator/audit").set(op());
    expect(audit.body.slice(0, 3).map((a: { action: string }) => a.action)).toEqual([
      "tenant.reset-password",
      "tenant.enable",
      "tenant.disable",
    ]);
  });

  it("desvincula un TPV para dejar sitio a otro", async () => {
    const { tenant } = await tenantWith("op-revocar", { tpv: 1 });
    await register("op-revocar", "Viejo");
    expect((await register("op-revocar", "Nuevo")).status).toBe(409);
    const detail = await request(app).get(`/api/operator/tenants/${tenant.id}`).set(op());
    const old = detail.body.devices[0];
    await request(app).post(`/api/operator/tenants/${tenant.id}/devices/${old.id}/revoke`).set(op()).expect(200);
    expect((await register("op-revocar", "Nuevo")).status).toBe(201);
  });
});
