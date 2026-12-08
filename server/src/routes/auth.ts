import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { AuthPayload, signToken } from "../auth";
import { h, HttpError } from "../http";
import { assertHandheldAllowed, clientInfo, registerHandheld } from "../handhelds";
import { handheldsChanged } from "../cloud/sync";

export const authRouter = Router();

const loginSchema = z.object({ pin: z.string().min(1) });

authRouter.post(
  "/login",
  h(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "PIN requerido");

    const user = await prisma.user.findFirst({ where: { pin: parsed.data.pin, active: true } });
    if (!user) throw new HttpError(401, "PIN incorrecto");

    const role = user.role as AuthPayload["role"];
    // Desde otro equipo es un comandero: se registra y necesita licencia
    const client = clientInfo(req);
    let handheldId: number | undefined;
    if (!client.local) {
      const { handheld, created } = await registerHandheld(client);
      if (created) void handheldsChanged();
      try {
        await assertHandheldAllowed(handheld.id);
      } catch (e) {
        if (e instanceof HttpError) {
          return res.status(e.status).json({ error: e.message, code: "HANDHELD_NOT_ALLOWED" });
        }
        throw e;
      }
      handheldId = handheld.id;
    }
    res.json({
      token: signToken({ userId: user.id, name: user.name, role, handheldId }),
      user: { id: user.id, name: user.name, role },
    });
  }),
);
