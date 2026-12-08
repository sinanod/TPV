import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { hashPassword } from "../auth";
import { createTenant, ModulePlan, randomPassword } from "../lib/tenants";
import { Args, parseArgs, requireString } from "./args";
import { getTenantModules, MODULE_CODES, MODULES } from "../lib/modules";

// Alta y gestión de restaurantes. Solo la usa el operador de la plataforma;
// no existe registro público.
//
//   npm run tenant -- create --name "Bar Pepe" --username barpepe [--password X] [--admin-pin 0000] [--demo]
//                            [--modules tpv:1,comandero:3,pedidos_online,pago_mesa]   (por defecto: tpv:1)
//   npm run tenant -- list
//   npm run tenant -- set-password --username barpepe [--password X]
//   npm run tenant -- disable --username barpepe
//   npm run tenant -- enable --username barpepe
//
// En producción (imagen Docker): node dist/cli/tenant.js <comando> ...

function parsePlan(value: string | true | undefined): ModulePlan | undefined {
  // --modules tpv:2,comandero:5,pedidos_online,pago_mesa
  if (typeof value !== "string") return undefined;
  return Object.fromEntries(
    value.split(",").map((part) => {
      const [code, qty] = part.trim().split(":");
      if (!(code in MODULES)) throw new Error(`Servicio desconocido: ${code}. Disponibles: ${MODULE_CODES.join(", ")}`);
      return [code, qty ? Number(qty) : 1];
    }),
  );
}

async function create(args: Args) {
  const { tenant, password, adminPin, slug } = await createTenant({
    name: requireString(args, "name"),
    username: requireString(args, "username"),
    password: typeof args.password === "string" ? args.password : undefined,
    adminPin: typeof args["admin-pin"] === "string" ? args["admin-pin"] : undefined,
    demo: !!args.demo,
    plan: parsePlan(args.modules),
  });
  const modules = await getTenantModules(tenant.id);

  console.log("Restaurante creado:");
  console.log(`  Nombre:      ${tenant.name}`);
  console.log(`  Usuario:     ${tenant.username}`);
  console.log(`  Contraseña:  ${password}`);
  console.log(`  PIN encargado (TPV local): ${adminPin}`);
  console.log(`  Servicios:   ${describeModules(modules)}`);
  console.log(`  Página de pedidos: /r/${slug} (se activa desde el portal)`);
  if (args.demo) console.log("  Con carta, mesas y personal de demostración.");
  console.log("Entrega estas credenciales al restaurante por un canal seguro; la contraseña no se vuelve a mostrar.");
}

function describeModules(modules: Awaited<ReturnType<typeof getTenantModules>>) {
  return MODULE_CODES.filter((c) => modules[c].active)
    .map((c) => (MODULES[c].unit ? `${MODULES[c].name} (${modules[c].quantity})` : MODULES[c].name))
    .join(", ");
}

async function list() {
  const tenants = await prisma.tenant.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { devices: { where: { revokedAt: null } } } }, modules: true },
  });
  if (!tenants.length) {
    console.log("No hay restaurantes dados de alta.");
    return;
  }
  for (const t of tenants) {
    console.log(
      `${t.active ? "activo  " : "INACTIVO"}  ${t.username.padEnd(20)} ${t.name.padEnd(30)} TPV: ${t._count.devices}  servicios: ${t.modules.map((m) => m.module).join(",")}`,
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
      console.log('  create --name "Bar Pepe" --username barpepe [--password X] [--admin-pin 0000] [--demo] [--modules tpv:1,comandero:3]');
      console.log("  Los servicios se gestionan después desde el panel del operador (/operador).");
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
