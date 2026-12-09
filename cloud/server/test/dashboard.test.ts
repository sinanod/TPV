import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/db";
import { hashPassword } from "../src/auth";
import { ALL_MODULES } from "./fixtures";

// Lunes 15 de junio de 2026, 14:00 en Madrid (12:00 UTC, horario de verano)
const NOW = new Date("2026-06-15T12:00:00Z");
const app = createApp();
let token: string;

async function order(tenantId: string, data: { status: string; total: number; openedAt: string; closedAt?: string; lines?: [string, number, number][] }) {
  return prisma.order.create({
    data: {
      tenantId,
      localUuid: `o-${Math.random()}`,
      tableLabel: "Sala · Mesa 1",
      status: data.status,
      total: data.total,
      openedAt: new Date(data.openedAt),
      closedAt: data.closedAt ? new Date(data.closedAt) : null,
      sourceAt: new Date(data.openedAt),
      lines: { create: (data.lines ?? []).map(([productName, qty, unitPrice]) => ({ productName, qty, unitPrice, status: "SENT" })) },
    },
  });
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  const tenant = await prisma.tenant.create({
    data: { name: "Bar Panel", username: "barpanel", passwordHash: await hashPassword("contraseña-segura"), modules: ALL_MODULES },
  });
  const sala = await prisma.zone.create({ data: { tenantId: tenant.id, name: "Sala", sortOrder: 0 } });
  const terraza = await prisma.zone.create({ data: { tenantId: tenant.id, name: "Terraza", sortOrder: 1 } });
  await prisma.diningTable.createMany({
    data: [
      { tenantId: tenant.id, zoneId: sala.id, number: 1, status: "OCCUPIED" },
      { tenantId: tenant.id, zoneId: sala.id, number: 2, status: "BILL_REQUESTED" },
      { tenantId: tenant.id, zoneId: sala.id, number: 3 },
      { tenantId: tenant.id, zoneId: terraza.id, number: 1 },
    ],
  });
  const t = tenant.id;
  // Hoy (desde las 00:00 de Madrid = 22:00 UTC del día anterior)
  await order(t, { status: "PAID", total: 10, openedAt: "2026-06-15T09:00:00Z", closedAt: "2026-06-15T10:00:00Z", lines: [["Caña", 3, 2], ["Agua", 2, 2]] });
  await order(t, { status: "PAID", total: 20, openedAt: "2026-06-14T22:10:00Z", closedAt: "2026-06-14T22:30:00Z", lines: [["Bravas", 2, 6.5], ["Caña", 3, 2.2]] });
  // Ayer a las 23:30 de Madrid: no es de hoy
  await order(t, { status: "PAID", total: 500, openedAt: "2026-06-14T21:00:00Z", closedAt: "2026-06-14T21:30:00Z", lines: [["Mariscada", 1, 500]] });
  // Abierta ahora
  await order(t, { status: "SENT", total: 13, openedAt: "2026-06-15T11:30:00Z", lines: [["Bravas", 2, 6.5]] });
  await order(t, { status: "CANCELLED", total: 40, openedAt: "2026-06-15T11:00:00Z", closedAt: "2026-06-15T11:10:00Z", lines: [["Caña", 20, 2]] });
  // Lunes pasado: antes de las 14:00 cuenta; después, no
  await order(t, { status: "PAID", total: 25, openedAt: "2026-06-08T09:00:00Z", closedAt: "2026-06-08T11:00:00Z" });
  await order(t, { status: "PAID", total: 99, openedAt: "2026-06-08T13:00:00Z", closedAt: "2026-06-08T14:00:00Z" });
  // Mismo mes del año pasado
  await order(t, { status: "PAID", total: 70, openedAt: "2025-06-10T12:00:00Z", closedAt: "2025-06-10T13:00:00Z" });
  // 1 de enero a las 00:30 en Madrid (23:30 UTC del 31 de diciembre)
  await order(t, { status: "PAID", total: 5, openedAt: "2025-12-31T23:00:00Z", closedAt: "2025-12-31T23:30:00Z" });

  const res = await request(app).post("/api/auth/login").send({ username: "barpanel", password: "contraseña-segura" });
  token = res.body.token;
});

afterAll(() => {
  vi.useRealTimers();
});

describe("panel «Hoy»", () => {
  it("compara hoy con el mismo día de la semana pasada hasta la misma hora", async () => {
    const res = await request(app).get("/api/portal/dashboard").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.today).toEqual({ revenue: 30, tickets: 2, averageTicket: 15 });
    expect(res.body.weekAgo).toEqual({ revenue: 25, tickets: 1, averageTicket: 25 });
    expect(res.body.open).toEqual({ count: 1, total: 13 });
  });

  it("ocupación por zona", async () => {
    const res = await request(app).get("/api/portal/dashboard").set("Authorization", `Bearer ${token}`);
    expect(res.body.zones).toEqual([
      expect.objectContaining({ name: "Sala", tables: 3, occupied: 1, billRequested: 1 }),
      expect.objectContaining({ name: "Terraza", tables: 1, occupied: 0, billRequested: 0 }),
    ]);
  });

  it("lo más vendido hoy cuenta lo cobrado y lo abierto, no lo cancelado ni lo de ayer", async () => {
    const res = await request(app).get("/api/portal/dashboard").set("Authorization", `Bearer ${token}`);
    expect(res.body.bestSellers).toEqual([
      { name: "Caña", qty: 6, revenue: 12.6 },
      { name: "Bravas", qty: 4, revenue: 26 },
      { name: "Agua", qty: 2, revenue: 4 },
    ]);
  });

  it("ventas por mes de este año y del anterior, con los meses de Madrid", async () => {
    const res = await request(app).get("/api/portal/dashboard").set("Authorization", `Bearer ${token}`);
    const { year, months } = res.body.monthly;
    expect(year).toBe(2026);
    expect(months).toHaveLength(12);
    expect(months[5]).toEqual({ month: 6, revenue: 30 + 500 + 25 + 99, previous: 70 });
    // La 00:30 del 1 de enero en Madrid es enero, aunque en UTC sea 31 de diciembre
    expect(months[0]).toEqual({ month: 1, revenue: 5, previous: 0 });
  });
});
