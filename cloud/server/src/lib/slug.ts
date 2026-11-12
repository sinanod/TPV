import { prisma } from "../db";
import { HttpError } from "./http";

// Dirección de la página de pedidos de cada restaurante: /r/<slug>

export const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;
const RESERVED = new Set(["admin", "api", "app", "login", "portal", "pedido", "pedidos", "r", "m", "www", "static", "assets"]);

export function slugify(text: string) {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function assertValidSlug(slug: string) {
  if (!SLUG_PATTERN.test(slug) || slug.includes("--")) {
    throw new HttpError(400, "La dirección solo puede llevar minúsculas, números y guiones (3 a 40 caracteres)");
  }
  if (RESERVED.has(slug)) throw new HttpError(400, "Esa dirección está reservada: elige otra");
}

/** Devuelve la dirección del restaurante, creándola a partir de su nombre si aún no tiene. */
export async function ensureTenantSlug(tenantId: string): Promise<string> {
  const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { slug: true, name: true } });
  if (tenant.slug) return tenant.slug;
  let base = slugify(tenant.name);
  if (base.length < 3 || RESERVED.has(base)) base = `restaurante-${base}`.replace(/-+$/, "");
  for (let i = 1; ; i++) {
    const candidate = i === 1 ? base : `${base.slice(0, 36)}-${i}`;
    const taken = await prisma.tenant.count({ where: { slug: candidate } });
    if (taken) continue;
    const updated = await prisma.tenant.updateMany({ where: { id: tenantId, slug: null }, data: { slug: candidate } });
    if (updated.count) return candidate;
    return (await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { slug: true } })).slug!;
  }
}
