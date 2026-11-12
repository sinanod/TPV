import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { hashPassword } from "../auth";
import { ensureTenantSlug } from "../lib/slug";

// Alta y gestión de restaurantes. Solo la usa el operador de la plataforma;
// no existe registro público.
//
//   npm run tenant -- create --name "Bar Pepe" --username barpepe [--password X] [--admin-pin 0000] [--demo]
//   npm run tenant -- list
//   npm run tenant -- set-password --username barpepe [--password X]
//   npm run tenant -- disable --username barpepe
//   npm run tenant -- enable --username barpepe
//
// En producción (imagen Docker): node dist/cli/tenant.js <comando> ...

type Args = Record<string, string | true>;

function parseArgs(argv: string[]): { command: string | undefined; args: Args } {
  const [command, ...rest] = argv;
  const args: Args = {};
  for (let i = 0; i < rest.length; i++) {
    const token = rest[i];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = next;
      i++;
    }
  }
  return { command, args };
}

function requireString(args: Args, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Falta --${key}`);
  }
  return value.trim();
}

function randomPassword() {
  // Sin caracteres ambiguos (0/O, 1/l/I) para dictarla por teléfono
  const alphabet = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 14 }, () => alphabet[crypto.randomInt(alphabet.length)]).join("");
}

async function seedDemoConfig(tenantId: string) {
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

async function create(args: Args) {
  const name = requireString(args, "name");
  const username = requireString(args, "username").toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) {
    throw new Error("El usuario debe tener 3-40 caracteres: letras minúsculas, números, punto, guion o guion bajo");
  }
  const password = typeof args.password === "string" ? args.password : randomPassword();
  if (password.length < 10) throw new Error("La contraseña debe tener al menos 10 caracteres");
  const adminPin = typeof args["admin-pin"] === "string" ? args["admin-pin"] : "0000";
  if (!/^\d{4,6}$/.test(adminPin)) throw new Error("El PIN de encargado debe tener entre 4 y 6 dígitos");

  const tenant = await prisma.tenant.create({
    data: {
      name,
      username,
      passwordHash: await hashPassword(password),
      // Un encargado inicial: sin él nadie podría entrar al TPV local tras vincularlo.
      staff: { create: { name: "Encargado", pin: adminPin, role: "ADMIN" } },
    },
  });
  if (args.demo) await seedDemoConfig(tenant.id);
  const slug = await ensureTenantSlug(tenant.id);

  console.log("Restaurante creado:");
  console.log(`  Nombre:      ${tenant.name}`);
  console.log(`  Usuario:     ${tenant.username}`);
  console.log(`  Contraseña:  ${password}`);
  console.log(`  PIN encargado (TPV local): ${adminPin}`);
  console.log(`  Página de pedidos: /r/${slug} (se activa desde el portal)`);
  if (args.demo) console.log("  Con carta, mesas y personal de demostración.");
  console.log("Entrega estas credenciales al restaurante por un canal seguro; la contraseña no se vuelve a mostrar.");
}

async function list() {
  const tenants = await prisma.tenant.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { devices: { where: { revokedAt: null } } } } },
  });
  if (!tenants.length) {
    console.log("No hay restaurantes dados de alta.");
    return;
  }
  for (const t of tenants) {
    console.log(
      `${t.active ? "activo  " : "INACTIVO"}  ${t.username.padEnd(20)} ${t.name.padEnd(30)} dispositivos: ${t._count.devices}`,
    );
  }
}

async function setPassword(args: Args) {
  const username = requireString(args, "username").toLowerCase();
  const password = typeof args.password === "string" ? args.password : randomPassword();
  if (password.length < 10) throw new Error("La contraseña debe tener al menos 10 caracteres");
  await prisma.tenant.update({ where: { username }, data: { passwordHash: await hashPassword(password) } });
  console.log(`Nueva contraseña para ${username}: ${password}`);
  console.log("Los servidores locales ya vinculados siguen funcionando (usan su propio token).");
}

async function setActive(args: Args, active: boolean) {
  const username = requireString(args, "username").toLowerCase();
  await prisma.tenant.update({ where: { username }, data: { active } });
  console.log(`${username} ${active ? "activado" : "desactivado: no podrá entrar al portal ni sincronizar"}.`);
}

async function main() {
  const { command, args } = parseArgs(process.argv.slice(2));
  switch (command) {
    case "create":
      return create(args);
    case "list":
      return list();
    case "set-password":
      return setPassword(args);
    case "disable":
      return setActive(args, false);
    case "enable":
      return setActive(args, true);
    default:
      console.log("Uso: tenant <create|list|set-password|disable|enable> [opciones]");
      console.log('  create --name "Bar Pepe" --username barpepe [--password X] [--admin-pin 0000] [--demo]');
      process.exitCode = 1;
  }
}

function describeError(e: unknown) {
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === "P2002") return "Ya existe un restaurante con ese usuario";
    if (e.code === "P2025") return "No existe ningún restaurante con ese usuario";
  }
  return e instanceof Error ? e.message : String(e);
}

main()
  .catch((e) => {
    console.error(`Error: ${describeError(e)}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
