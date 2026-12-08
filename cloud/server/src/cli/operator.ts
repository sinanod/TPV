import { Prisma } from "@prisma/client";
import { prisma } from "../db";
import { hashPassword } from "../auth";
import { randomPassword } from "../lib/tenants";
import { Args, parseArgs, requireString } from "./args";

// Cuentas del panel del operador (/operador). La primera se crea aquí; no hay
// registro público.
//
//   npm run operator -- create --username ana --name "Ana García" [--password X]
//   npm run operator -- list
//   npm run operator -- set-password --username ana [--password X]
//   npm run operator -- disable --username ana
//   npm run operator -- enable --username ana
//
// En producción (imagen Docker): node dist/cli/operator.js <comando> ...

function passwordFrom(args: Args) {
  const password = typeof args.password === "string" ? args.password : randomPassword();
  if (password.length < 12) throw new Error("La contraseña del operador debe tener al menos 12 caracteres");
  return password;
}

async function create(args: Args) {
  const username = requireString(args, "username").toLowerCase();
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error("Usuario no válido (3-40: minúsculas, números, . _ -)");
  const password = passwordFrom(args);
  const op = await prisma.operator.create({
    data: { username, name: requireString(args, "name"), passwordHash: await hashPassword(password) },
  });
  console.log("Operador creado:");
  console.log(`  Usuario:    ${op.username}`);
  console.log(`  Contraseña: ${password}`);
  console.log("Entra en <portal>/operador. La contraseña no se vuelve a mostrar.");
}

async function list() {
  const ops = await prisma.operator.findMany({ orderBy: { createdAt: "asc" } });
  if (!ops.length) return console.log("No hay operadores.");
  for (const o of ops) {
    const last = o.lastLoginAt ? o.lastLoginAt.toISOString().slice(0, 16).replace("T", " ") : "nunca";
    console.log(`${o.active ? "activo  " : "INACTIVO"}  ${o.username.padEnd(20)} ${o.name.padEnd(30)} último acceso: ${last}`);
  }
}

async function setPassword(args: Args) {
  const username = requireString(args, "username").toLowerCase();
  const password = passwordFrom(args);
  await prisma.operator.update({ where: { username }, data: { passwordHash: await hashPassword(password) } });
  console.log(`Nueva contraseña para ${username}: ${password}`);
}

async function setActive(args: Args, active: boolean) {
  const username = requireString(args, "username").toLowerCase();
  await prisma.operator.update({ where: { username }, data: { active } });
  console.log(`${username} ${active ? "activado" : "desactivado"}.`);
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
      console.log("Uso: operator <create|list|set-password|disable|enable> [opciones]");
      console.log('  create --username ana --name "Ana García" [--password X]');
      process.exitCode = 1;
  }
}

main()
  .catch((e) => {
    const msg =
      e instanceof Prisma.PrismaClientKnownRequestError
        ? e.code === "P2002"
          ? "Ya existe un operador con ese usuario"
          : e.code === "P2025"
            ? "No existe ese operador"
            : e.message
        : e instanceof Error
          ? e.message
          : String(e);
    console.error(`Error: ${msg}`);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
