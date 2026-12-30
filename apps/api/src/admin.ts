import type { PrismaClient } from "@prisma/client";
import { Router } from "express";

export function adminRouter(db: PrismaClient) {
  const router = Router();
  router.post("/users/:id/role", async (req, res) => {
    const role = req.body?.role;
    const id = String(req.params.id);
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) ||
        (role !== "VIEWER" && role !== "UPLOADER")) {
      res.status(400).json({ error: "Supply a user UUID and VIEWER or UPLOADER role." });
      return;
    }
    const result = await db.user.updateMany({ where: { id, role: { not: "ADMIN" } }, data: { role } });
    if (!result.count) {
      res.status(404).json({ error: "No manageable user found." });
      return;
    }
    res.sendStatus(204);
  });

  router.post("/videos/:id/approval", async (req, res) => {
    const id = String(req.params.id);
    const approved = req.body?.approved;
    if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id) || typeof approved !== "boolean") {
      res.sendStatus(400);
      return;
    }
    const updated = await db.video.updateMany({
      where: approved ? { id, source: { state: "READY" } } : { id }, data: { approved }
    });
    res.sendStatus(updated.count ? 204 : 404);
  });
  return router;
}
