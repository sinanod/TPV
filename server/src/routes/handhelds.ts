import { Router } from "express";
import { prisma } from "../db";
import { requireAdmin, requireAuth } from "../auth";
import { h, HttpError } from "../http";
import { handheldAllowance, licensedHandhelds } from "../handhelds";
import { handheldsChanged } from "../cloud/sync";

// Panel «Comanderos» del encargado: qué móviles entran al TPV, cuáles tienen
// licencia y desactivar los que ya no se usan para liberar la suya.
export const handheldsRouter = Router();

async function view() {
  const allowance = await handheldAllowance();
  const [all, licensed] = await Promise.all([
    prisma.handheld.findMany({ orderBy: [{ revokedAt: "asc" }, { createdAt: "asc" }] }),
    licensedHandhelds(allowance),
  ]);
  const licensedIds = new Set(licensed.map((x) => x.id));
  return {
    allowance,
    inUse: licensed.length,
    handhelds: all.map((x) => ({
      id: x.id,
      name: x.name,
      platform: x.platform,
      createdAt: x.createdAt,
      lastSeenAt: x.lastSeenAt,
      active: !x.revokedAt,
      licensed: licensedIds.has(x.id),
    })),
  };
}

handheldsRouter.get("/handhelds", requireAuth, requireAdmin, h(async (_req, res) => res.json(await view())));

function idParam(raw: string) {
  const id = Number(raw);
  if (!Number.isInteger(id)) throw new HttpError(400, "Dispositivo no válido");
  return id;
}

handheldsRouter.post(
  "/handhelds/:id/revoke",
  requireAuth,
  requireAdmin,
  h(async (req, res) => {
    const id = idParam(req.params.id);
    if (req.auth!.handheldId === id) throw new HttpError(409, "No puedes desactivar el dispositivo desde el que estás");
    const r = await prisma.handheld.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!r.count) throw new HttpError(404, "Dispositivo no encontrado");
    await handheldsChanged();
    res.json(await view());
  }),
);

handheldsRouter.post(
  "/handhelds/:id/reactivate",
  requireAuth,
  requireAdmin,
  h(async (req, res) => {
    const id = idParam(req.params.id);
    // Vuelve a la cola: tendrá licencia si queda alguna libre por delante
    const r = await prisma.handheld.updateMany({
      where: { id, revokedAt: { not: null } },
      data: { revokedAt: null, createdAt: new Date() },
    });
    if (!r.count) throw new HttpError(404, "Dispositivo no encontrado");
    await handheldsChanged();
    res.json(await view());
  }),
);

handheldsRouter.delete(
  "/handhelds/:id",
  requireAuth,
  requireAdmin,
  h(async (req, res) => {
    const id = idParam(req.params.id);
    const handheld = await prisma.handheld.findUnique({ where: { id } });
    if (!handheld) throw new HttpError(404, "Dispositivo no encontrado");
    if (!handheld.revokedAt) throw new HttpError(409, "Desactívalo antes de borrarlo");
    await prisma.handheld.delete({ where: { id } });
    res.json(await view());
  }),
);
