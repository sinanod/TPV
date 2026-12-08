import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { prisma } from "../db";
import { authenticateOperator, hashPassword, requireOperator, signOperatorToken } from "../auth";
import { h, HttpError } from "../lib/http";
import { loginLimiter } from "./auth";
import { getTenantModules, MODULE_CODES, MODULES, moduleUsage } from "../lib/modules";
import { createTenant, normalizePlan, randomPassword, USERNAME_RE, USERNAME_RULE } from "../lib/tenants";
import { bumpConfig } from "../lib/configSync";
import { disconnectDevice, emitToPortal, isDeviceOnline } from "../realtime";

// Panel del operador de la plataforma: alta de restaurantes y servicios
// contratados. Los restaurantes no pueden cambiar su plan: lo hace el operador.

export const operatorRouter = Router();

operatorRouter.post(
  "/login",
  loginLimiter,
  h(async (req, res) => {
    const { username, password } = z.object({ username: z.string().trim().min(1), password: z.string().min(1) }).parse(req.body);
    const operator = await authenticateOperator(username, password);
    if (!operator) throw new HttpError(401, "Usuario o contraseña incorrectos");
    await prisma.operator.update({ where: { id: operator.id }, data: { lastLoginAt: new Date() } });
    res.json({ token: signOperatorToken(operator.id), operator: { id: operator.id, name: operator.name, username: operator.username } });
  }),
);

operatorRouter.use(requireOperator);

function audit(operatorId: string, tenantId: string | null, action: string, detail?: Prisma.InputJsonValue) {
  return prisma.operatorAudit.create({ data: { operatorId, tenantId, action, detail } });
}

operatorRouter.get(
  "/me",
  h(async (req, res) => {
    const op = await prisma.operator.findUniqueOrThrow({ where: { id: req.operatorId } });
    res.json({ id: op.id, name: op.name, username: op.username });
  }),
);

operatorRouter.get("/catalog", (_req, res) => {
  res.json(MODULE_CODES.map((code) => ({ code, ...MODULES[code] })));
});

type Modules = Awaited<ReturnType<typeof getTenantModules>>;
type Usage = Awaited<ReturnType<typeof moduleUsage>>;

/** Avisos para el operador: más uso del contratado o servicios activados sin contratar. */
function warnings(modules: Modules, usage: Usage) {
  const list: string[] = [];
  if (usage.tpv > modules.tpv.quantity) list.push(`${usage.tpv} TPV vinculados y ${modules.tpv.quantity} contratados`);
  if (usage.comandero > modules.comandero.quantity) {
    list.push(
      modules.comandero.active
        ? `${usage.comandero} comanderos dados de alta y ${modules.comandero.quantity} contratados (los que sobran no pueden entrar)`
        : `${usage.comandero} comanderos dados de alta sin el servicio contratado (no pueden entrar)`,
    );
  }
  return list;
}

operatorRouter.get(
  "/tenants",
  h(async (_req, res) => {
    const tenants = await prisma.tenant.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        modules: true,
        devices: { where: { revokedAt: null }, select: { id: true, lastSeenAt: true, handhelds: true } },
      },
    });
    res.json(
      await Promise.all(
        tenants.map(async (t) => {
          const modules = await getTenantModules(t.id);
          const usage: Usage = {
            tpv: t.devices.length,
            comandero: t.devices.reduce((n, d) => n + (Array.isArray(d.handhelds) ? d.handhelds.length : 0), 0),
          };
          const lastSeen = t.devices.map((d) => d.lastSeenAt?.getTime() ?? 0).reduce((a, b) => Math.max(a, b), 0);
          return {
            id: t.id,
            name: t.name,
            username: t.username,
            active: t.active,
            createdAt: t.createdAt,
            modules,
            usage,
            online: t.devices.some((d) => isDeviceOnline(d.id)),
            lastSeenAt: lastSeen ? new Date(lastSeen) : null,
            warnings: warnings(modules, usage),
          };
        }),
      ),
    );
  }),
);

const planSchema = z.record(z.enum(MODULE_CODES), z.number().int().min(0).max(1000));

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  username: z.string().trim().toLowerCase().regex(USERNAME_RE, USERNAME_RULE),
  password: z.string().min(10).max(200).optional(),
  adminPin: z.string().regex(/^\d{4,6}$/, "El PIN de encargado debe tener entre 4 y 6 dígitos").optional(),
  demo: z.boolean().optional(),
  plan: planSchema.optional(),
});

operatorRouter.post(
  "/tenants",
  h(async (req, res) => {
    const input = createSchema.parse(req.body);
    if (input.plan && !(input.plan.tpv && input.plan.tpv > 0)) throw new HttpError(400, "El TPV es el servicio base: no se puede quitar");
    if (await prisma.tenant.findUnique({ where: { username: input.username } })) {
      throw new HttpError(409, "Ya existe un restaurante con ese usuario");
    }
    const { tenant, password, adminPin, slug } = await createTenant(input);
    await audit(req.operatorId!, tenant.id, "tenant.create", { name: tenant.name, username: tenant.username, plan: input.plan ?? { tpv: 1 } });
    // La contraseña solo se devuelve aquí: no se guarda en claro
    res.status(201).json({ id: tenant.id, name: tenant.name, username: tenant.username, password, adminPin, slug });
  }),
);

async function tenantDetail(tenantId: string) {
  const tenant = await prisma.tenant.findUnique({
    where: { id: tenantId },
    include: {
      settings: { select: { tradeName: true, nif: true, onlineOrdersEnabled: true, onlinePaymentsEnabled: true } },
      devices: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!tenant) throw new HttpError(404, "Restaurante no encontrado");
  const [modules, usage, audit] = await Promise.all([
    getTenantModules(tenantId),
    moduleUsage(tenantId),
    prisma.operatorAudit.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" },
      take: 50,
      include: { operator: { select: { name: true } } },
    }),
  ]);
  return {
    id: tenant.id,
    name: tenant.name,
    username: tenant.username,
    slug: tenant.slug,
    active: tenant.active,
    createdAt: tenant.createdAt,
    settings: tenant.settings,
    modules,
    usage,
    warnings: warnings(modules, usage),
    devices: tenant.devices.map((d) => ({
      id: d.id,
      name: d.name,
      createdAt: d.createdAt,
      lastSeenAt: d.lastSeenAt,
      revokedAt: d.revokedAt,
      online: !d.revokedAt && isDeviceOnline(d.id),
      handhelds: Array.isArray(d.handhelds) ? d.handhelds : [],
    })),
    audit: audit.map((a) => ({ id: a.id, action: a.action, detail: a.detail, at: a.createdAt, operator: a.operator?.name ?? null })),
  };
}

operatorRouter.get(
  "/tenants/:id",
  h(async (req, res) => res.json(await tenantDetail(req.params.id))),
);

operatorRouter.put(
  "/tenants/:id/modules",
  h(async (req, res) => {
    const tenantId = req.params.id;
    const plan = planSchema.parse(req.body.modules);
    let rows;
    try {
      rows = normalizePlan(plan);
    } catch (e) {
      throw new HttpError(400, (e as Error).message);
    }
    await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const before = await getTenantModules(tenantId);
    await prisma.$transaction([
      prisma.tenantModule.deleteMany({ where: { tenantId, module: { notIn: rows.map((r) => r.module) } } }),
      ...rows.map((r) =>
        prisma.tenantModule.upsert({
          where: { tenantId_module: { tenantId, module: r.module } },
          create: { tenantId, ...r },
          update: { quantity: r.quantity },
        }),
      ),
    ]);
    const after = await getTenantModules(tenantId);
    const changes = MODULE_CODES.filter(
      (c) => before[c].active !== after[c].active || before[c].quantity !== after[c].quantity,
    ).map((c) => ({ module: c, from: before[c].active ? before[c].quantity : 0, to: after[c].active ? after[c].quantity : 0 }));
    if (changes.length) {
      await audit(req.operatorId!, tenantId, "modules.update", { changes });
      // Los TPV aplican el cambio (comanderos, pedidos online) y el portal muestra el plan nuevo
      await bumpConfig(tenantId);
      emitToPortal(tenantId, "plan:updated");
    }
    res.json(await tenantDetail(tenantId));
  }),
);

operatorRouter.put(
  "/tenants/:id/active",
  h(async (req, res) => {
    const { active } = z.object({ active: z.boolean() }).parse(req.body);
    const tenant = await prisma.tenant.update({ where: { id: req.params.id }, data: { active } });
    if (!active) {
      // Suspendido: deja de sincronizar ya, no al caducar la sesión
      const devices = await prisma.device.findMany({ where: { tenantId: tenant.id }, select: { id: true } });
      devices.forEach((d) => disconnectDevice(d.id));
    }
    await audit(req.operatorId!, tenant.id, active ? "tenant.enable" : "tenant.disable");
    res.json(await tenantDetail(tenant.id));
  }),
);

operatorRouter.put(
  "/tenants/:id/name",
  h(async (req, res) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(120) }).parse(req.body);
    const before = await prisma.tenant.findUniqueOrThrow({ where: { id: req.params.id } });
    await prisma.tenant.update({ where: { id: before.id }, data: { name } });
    await audit(req.operatorId!, before.id, "tenant.rename", { from: before.name, to: name });
    res.json(await tenantDetail(before.id));
  }),
);

operatorRouter.post(
  "/tenants/:id/reset-password",
  h(async (req, res) => {
    const password = randomPassword();
    await prisma.tenant.update({ where: { id: req.params.id }, data: { passwordHash: await hashPassword(password) } });
    await audit(req.operatorId!, req.params.id, "tenant.reset-password");
    // Los TPV ya vinculados siguen funcionando: usan su propio token
    res.json({ password });
  }),
);

operatorRouter.post(
  "/tenants/:id/devices/:deviceId/revoke",
  h(async (req, res) => {
    const { id: tenantId, deviceId } = req.params;
    const result = await prisma.device.updateMany({
      where: { id: deviceId, tenantId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (result.count === 0) throw new HttpError(404, "TPV no encontrado");
    disconnectDevice(deviceId);
    const device = await prisma.device.findUniqueOrThrow({ where: { id: deviceId } });
    await audit(req.operatorId!, tenantId, "device.revoke", { name: device.name });
    emitToPortal(tenantId, "devices:updated");
    // Sus comanderos dejan de contar: los demás TPV recalculan
    await bumpConfig(tenantId);
    res.json(await tenantDetail(tenantId));
  }),
);

operatorRouter.get(
  "/audit",
  h(async (_req, res) => {
    const rows = await prisma.operatorAudit.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { operator: { select: { name: true } }, tenant: { select: { name: true } } },
    });
    res.json(
      rows.map((a) => ({
        id: a.id,
        action: a.action,
        detail: a.detail,
        at: a.createdAt,
        operator: a.operator?.name ?? null,
        tenant: a.tenant ? { id: a.tenantId, name: a.tenant.name } : null,
      })),
    );
  }),
);
