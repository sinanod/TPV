import crypto from "crypto";
import { prisma } from "../db";
import { hashPassword } from "../auth";
import { ensureTenantSlug } from "./slug";
import { MODULES, ModuleCode } from "./modules";

// Alta de restaurantes: la usan el panel del operador y la CLI.

export const USERNAME_RE = /^[a-z0-9._-]{3,40}$/;
export const USERNAME_RULE =
  "El usuario debe tener 3-40 caracteres: letras minúsculas, números, punto, guion o guion bajo";

export function randomPassword() {
  // Sin caracteres ambiguos (0/O, 1/l/I) para dictarla por teléfono
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 14 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
}

export async function seedDemoConfig(tenantId: string) {
  const interior = await prisma.zone.create({ data: { tenantId, name: "Interior", sortOrder: 0 } });
  const terraza = await prisma.zone.create({ data: { tenantId, name: "Terraza", sortOrder: 1 } });
  await prisma.diningTable.createMany({
    data: [
      { tenantId, zoneId: interior.id, number: 1, capacity: 2 },
      { tenantId, zoneId: interior.id, number: 2, capacity: 4 },
      { tenantId, zoneId: interior.id, number: 3, capacity: 4 },
      { tenantId, zoneId: interior.id, number: 4, capacity: 6 },
      { tenantId, zoneId: terraza.id, number: 1, capacity: 4 },
      { tenantId, zoneId: terraza.id, number: 2, capacity: 4 },
    ],
  });

  // Impresoras de ejemplo: hay que poner las IP reales desde el portal
  const cocina = await prisma.printer.create({ data: { tenantId, name: "Cocina", address: "192.168.1.200" } });
  const barra = await prisma.printer.create({ data: { tenantId, name: "Barra", address: "192.168.1.201" } });

  const bebidas = await prisma.category.create({ data: { tenantId, name: "Bebidas", printerId: barra.id, sortOrder: 0 } });
  const comida = await prisma.category.create({ data: { tenantId, name: "Comida", printerId: cocina.id, sortOrder: 1 } });
  const postres = await prisma.category.create({ data: { tenantId, name: "Postres", printerId: cocina.id, sortOrder: 2 } });
  // Con sus alérgenos declarados, para poder venderlos online
  const products: [string, string, number, string[], string?][] = [
    [bebidas.id, "Caña", 2.2, ["gluten"], "Cerveza de barril, 20 cl"],
    [bebidas.id, "Agua", 1.5, [], "Botella de 50 cl"],
    [bebidas.id, "Refresco", 2.5, [], "Lata de 33 cl"],
    [bebidas.id, "Vino de la casa", 3.0, ["sulfitos"]],
    [comida.id, "Patatas bravas", 6.5, ["huevos", "mostaza"], "Con salsa brava y alioli"],
    [comida.id, "Tortilla española", 7.0, ["huevos"], "Jugosa, con cebolla"],
    [comida.id, "Ensalada mixta", 8.5, ["pescado", "huevos"], "Lechuga, tomate, atún y huevo"],
    [comida.id, "Hamburguesa", 11.0, ["gluten", "lacteos", "sesamo", "mostaza"], "Ternera, queso y patatas"],
    [postres.id, "Tarta de queso", 4.5, ["lacteos", "huevos", "gluten"], "Casera"],
    [postres.id, "Flan casero", 3.5, ["lacteos", "huevos"]],
  ];
  await prisma.product.createMany({
    data: products.map(([categoryId, name, price, allergens, description], sortOrder) => ({
      tenantId,
      categoryId,
      name,
      price,
      sortOrder,
      allergens,
      description: description ?? "",
      // La caña no se vende para llevar
      onlineAvailable: name !== "Caña",
    })),
  });
  // Horario de pedidos online de ejemplo (los pedidos se activan en el portal)
  const lunchAndDinner = [
    ["12:30", "16:00"],
    ["20:00", "23:30"],
  ];
  await prisma.tenantSettings.upsert({
    where: { tenantId },
    create: { tenantId, onlineOrderHours: Object.fromEntries(["1", "2", "3", "4", "5", "6", "7"].map((d) => [d, lunchAndDinner])) },
    update: {},
  });

  await prisma.staff.createMany({
    data: [
      { tenantId, name: "Ana", pin: "1111", role: "WAITER" },
      { tenantId, name: "Luis", pin: "2222", role: "WAITER" },
      { tenantId, name: "Cocina", pin: "9999", role: "KITCHEN" },
    ],
  });
}

export type ModulePlan = Partial<Record<ModuleCode, number>>;

/** Plan por defecto: solo el TPV, con un terminal. */
export const DEFAULT_PLAN: ModulePlan = { tpv: 1 };

export function normalizePlan(plan: ModulePlan): { module: ModuleCode; quantity: number }[] {
  const rows = (Object.entries(plan) as [ModuleCode, number | undefined][])
    .filter(([code, q]) => code in MODULES && q !== undefined && q > 0)
    .map(([module, q]) => ({ module, quantity: Math.min(Math.floor(q!), MODULES[module].maxQuantity) }));
  if (!rows.some((r) => r.module === "tpv")) throw new Error("El TPV es el servicio base: no se puede quitar");
  return rows;
}

export interface NewTenant {
  name: string;
  username: string;
  password?: string;
  adminPin?: string;
  demo?: boolean;
  plan?: ModulePlan;
}

/** Crea el restaurante con su encargado y sus servicios. La contraseña solo se devuelve aquí. */
export async function createTenant(input: NewTenant) {
  const username = input.username.trim().toLowerCase();
  if (!USERNAME_RE.test(username)) throw new Error(USERNAME_RULE);
  const password = input.password ?? randomPassword();
  if (password.length < 10) throw new Error("La contraseña debe tener al menos 10 caracteres");
  const adminPin = input.adminPin ?? "0000";
  if (!/^\d{4,6}$/.test(adminPin)) throw new Error("El PIN de encargado debe tener entre 4 y 6 dígitos");
  const modules = normalizePlan(input.plan ?? DEFAULT_PLAN);

  const tenant = await prisma.tenant.create({
    data: {
      name: input.name.trim(),
      username,
      passwordHash: await hashPassword(password),
      // Un encargado inicial: sin él nadie podría entrar al TPV local tras vincularlo.
      staff: { create: { name: "Encargado", pin: adminPin, role: "ADMIN" } },
      modules: { create: modules },
    },
  });
  if (input.demo) await seedDemoConfig(tenant.id);
  const slug = await ensureTenantSlug(tenant.id);
  return { tenant, password, adminPin, slug };
}
