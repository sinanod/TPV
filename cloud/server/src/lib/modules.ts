import { prisma } from "../db";
import { HttpError } from "./http";

// Servicios que se contratan por separado. El TPV es la base: sin él no hay
// comandas a las que lleguen los pedidos ni camareros que atender.

export const MODULES = {
  tpv: {
    name: "TPV",
    description: "Servidor local y pantalla de TPV en el PC, impresión por familias, cobro, VERI*FACTU, tickets por email y portal.",
    base: true,
    unit: "terminales TPV",
    maxQuantity: 50,
  },
  comandero: {
    name: "Comandero",
    description: "App de camareros (Android e iPhone) para tomar comandas y cobrar en la mesa.",
    base: false,
    unit: "dispositivos",
    maxQuantity: 200,
  },
  pedidos_online: {
    name: "Pedidos online",
    description: "Web de pedidos para recoger en el local, con pago online y comanda automática en cocina.",
    base: false,
    unit: null,
    maxQuantity: 1,
  },
  pago_mesa: {
    name: "Pago en mesa con QR",
    description: "El cliente ve su cuenta escaneando el QR de la mesa y paga (toda o solo lo suyo) desde el móvil.",
    base: false,
    unit: null,
    maxQuantity: 1,
  },
} as const;

export type ModuleCode = keyof typeof MODULES;
export const MODULE_CODES = Object.keys(MODULES) as [ModuleCode, ...ModuleCode[]];

export type TenantModules = Record<ModuleCode, { active: boolean; quantity: number; since: Date | null }>;

export async function getTenantModules(tenantId: string): Promise<TenantModules> {
  const rows = await prisma.tenantModule.findMany({ where: { tenantId } });
  const byCode = new Map(rows.map((r) => [r.module, r]));
  return Object.fromEntries(
    MODULE_CODES.map((code) => {
      const row = byCode.get(code);
      return [code, { active: !!row, quantity: row?.quantity ?? 0, since: row?.since ?? null }];
    }),
  ) as TenantModules;
}

export async function hasModule(tenantId: string, code: ModuleCode) {
  return (await prisma.tenantModule.count({ where: { tenantId, module: code } })) > 0;
}

/** Para las acciones de un servicio no contratado: el restaurante lo ve en «Mi plan». */
export async function requireModule(tenantId: string, code: ModuleCode) {
  if (!(await hasModule(tenantId, code))) {
    throw new HttpError(403, `El servicio «${MODULES[code].name}» no está contratado. Puedes solicitarlo desde «Mi plan».`);
  }
}

/** Uso actual de los servicios con unidades: TPV vinculados y comanderos dados de alta. */
export async function moduleUsage(tenantId: string) {
  const devices = await prisma.device.findMany({ where: { tenantId, revokedAt: null }, select: { handhelds: true } });
  const handhelds = devices.reduce((n, d) => n + (Array.isArray(d.handhelds) ? d.handhelds.length : 0), 0);
  return { tpv: devices.length, comandero: handhelds };
}
