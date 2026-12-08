import os from "os";
import { Request } from "express";
import { prisma } from "./db";
import { HttpError } from "./http";
import { getSettings } from "./settings";

// Licencias del servicio «Comandero». Cuenta todo lo que entra al TPV desde
// otro equipo (apps de camarero, navegadores de la sala); la pantalla del
// propio PC del TPV no cuenta.

/** Sin vincular a la nube no hay plan que consultar: se permite uno para probar. */
export const TRIAL_HANDHELDS = 1;

export type Allowance =
  | { mode: "trial"; limit: number }
  | { mode: "contracted"; limit: number; contracted: number }
  | { mode: "not-contracted"; limit: 0 }
  // Nube anterior a los servicios contratados: no hay límite que aplicar
  | { mode: "unlimited"; limit: null };

export async function handheldAllowance(): Promise<Allowance> {
  if (!(await prisma.cloudLink.findUnique({ where: { id: 1 } }))) return { mode: "trial", limit: TRIAL_HANDHELDS };
  const modules = (await getSettings()).modules;
  if (!modules) return { mode: "unlimited", limit: null };
  if (!modules.comandero.enabled) return { mode: "not-contracted", limit: 0 };
  return { mode: "contracted", limit: modules.comandero.availableForThisDevice, contracted: modules.comandero.quantity };
}

/** Los que tienen licencia: los primeros activos por orden de alta. */
export async function licensedHandhelds(allowance?: Allowance) {
  const { limit } = allowance ?? (await handheldAllowance());
  return prisma.handheld.findMany({
    where: { revokedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    ...(limit === null ? {} : { take: limit }),
  });
}

function denial(allowance: Allowance) {
  switch (allowance.mode) {
    case "trial":
      return `Sin vincular el TPV a la nube solo se puede usar ${TRIAL_HANDHELDS} comandero de prueba.`;
    case "not-contracted":
      return "El servicio Comandero no está contratado. El encargado puede solicitarlo desde el portal («Mi plan»).";
    default:
      return `Ya están en uso todos los comanderos contratados (${allowance.limit}). El encargado puede desactivar alguno en el TPV (Comanderos) o ampliar el plan.`;
  }
}

/** Lanza 403 si el dispositivo está desactivado o no tiene licencia. */
export async function assertHandheldAllowed(id: number) {
  const handheld = await prisma.handheld.findUnique({ where: { id } });
  if (!handheld || handheld.revokedAt) {
    throw new HttpError(403, "Este dispositivo se ha desactivado en el TPV. Pide al encargado que lo vuelva a activar.");
  }
  const allowance = await handheldAllowance();
  if (allowance.limit === null) return handheld;
  const licensed = await licensedHandhelds(allowance);
  if (!licensed.some((h) => h.id === id)) throw new HttpError(403, denial(allowance));
  return handheld;
}

// ---------- Quién llama ----------

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

function ownAddresses() {
  const set = new Set<string>();
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) {
      set.add(a.address);
      if (a.family === "IPv4") set.add(`::ffff:${a.address}`);
    }
  }
  return set;
}

export interface ClientInfo {
  /** El propio PC del TPV (Electron o navegador en esa máquina): no es un comandero */
  local: boolean;
  deviceKey: string;
  name: string;
  platform: "android" | "ios" | "web";
}

const header = (req: Request, name: string) => {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
};

export function clientInfo(req: Request): ClientInfo {
  const address = req.socket.remoteAddress ?? "";
  const client = header(req, "x-tpv-client").toLowerCase();
  const platform = client.includes("android") ? "android" : client.includes("ios") ? "ios" : "web";
  // Las apps de camarero siempre cuentan, aunque lleguen por 127.0.0.1 (emulador, túnel…)
  const isApp = client.startsWith("comandero");
  const local = !isApp && (LOOPBACK.has(address) || ownAddresses().has(address));
  const sentKey = header(req, "x-tpv-device").slice(0, 100);
  const ip = address.replace(/^::ffff:/, "");
  const deviceKey = /^[\w.:-]{8,100}$/.test(sentKey) ? `${platform}:${sentKey}` : `ip:${ip}`;
  const defaultName = platform === "web" ? `Navegador (${ip})` : `${platform === "ios" ? "iPhone" : "Android"} (${ip})`;
  let name = defaultName;
  try {
    name = decodeURIComponent(header(req, "x-tpv-device-name")).slice(0, 60) || defaultName;
  } catch {
    // Nombre mal codificado: se usa el genérico
  }
  return { local, deviceKey, name, platform };
}

/** Da de alta (o actualiza) el dispositivo al entrar con PIN. `created` indica si es nuevo. */
export async function registerHandheld(info: ClientInfo) {
  const existing = await prisma.handheld.findUnique({ where: { deviceKey: info.deviceKey } });
  if (existing) {
    const handheld = await prisma.handheld.update({
      where: { id: existing.id },
      data: { name: info.name, platform: info.platform, lastSeenAt: new Date() },
    });
    return { handheld, created: false };
  }
  const handheld = await prisma.handheld.create({
    data: { deviceKey: info.deviceKey, name: info.name, platform: info.platform },
  });
  return { handheld, created: true };
}

const SEEN_THROTTLE_MS = 60_000;
const lastTouched = new Map<number, number>();

export async function touchHandheld(id: number) {
  const now = Date.now();
  if (now - (lastTouched.get(id) ?? 0) < SEEN_THROTTLE_MS) return;
  lastTouched.set(id, now);
  await prisma.handheld.update({ where: { id }, data: { lastSeenAt: new Date(now) } }).catch(() => {});
}
