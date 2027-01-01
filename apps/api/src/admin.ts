import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { playback } from "./hls.js";
import { uuid } from "./reports.js";

const videoFields = {
  id: true, title: true, premium: true, category: true, createdAt: true, revision: true,
  creator: { select: { displayName: true } }
} as const;
const pending = { approved: false, revision: 0, source: { state: "READY" } } as const;
const pageSize = 20;

// Mounted behind requireRole("ADMIN") for every request, including individual segments.
export function adminRouter(db: PrismaClient, revokeUploads: (id: string) => void) {
  const router = Router();
  router.get("/videos/:id/hls/:asset", playback(db, "admin"));

  router.get("/dashboard", async (req, res) => {
    const { section = "pending", page = "1" } = req.query;
    if (typeof page !== "string" || !/^[1-9]\d{0,5}$/.test(page) ||
        typeof section !== "string" || !["pending", "published", "withheld", "reports", "users"].includes(section)) {
      return void res.sendStatus(400);
    }
    const paging = { skip: (Number(page) - 1) * pageSize, take: pageSize };
    const [queue, reports, published, withheld, users] = await db.$transaction([
      db.video.count({ where: pending }),
      db.videoReport.count({ where: { closedAt: null } }),
      db.video.count({ where: { approved: true, source: { state: "READY" } } }),
      db.video.count({ where: { approved: false, revision: { gt: 0 }, source: { state: "READY" } } }),
      db.user.count()
    ]);
    const counts = { pending: queue, reports, published, withheld, users };
    const orderBy = [{ createdAt: "asc" }, { id: "asc" }] as const;
    let items;
    if (section === "users") {
      items = await db.user.findMany({
        ...paging, orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        select: { id: true, displayName: true, email: true, role: true }
      });
    } else if (section === "reports") {
      items = await db.videoReport.findMany({
        ...paging, where: { closedAt: null }, orderBy: [...orderBy],
        select: { id: true, reason: true, createdAt: true, video: { select: videoFields } }
      });
    } else {
      items = await db.video.findMany({
        ...paging, orderBy: [...orderBy], select: videoFields,
        where: {
          approved: section === "published", source: { state: "READY" },
          revision: section === "pending" ? 0 : section === "withheld" ? { gt: 0 } : undefined
        }
      });
    }
    res.json({ counts, pageSize, items });
  });

  router.post("/users/:id/role", async (req, res) => {
    const role = req.body?.role;
    const id = String(req.params.id);
    if (!uuid.test(id) || (role !== "VIEWER" && role !== "UPLOADER")) {
      return void res.status(400).json({ error: "Supply a user UUID and VIEWER or UPLOADER role." });
    }
    const changed = await db.$transaction(async tx => {
      const result = await tx.user.updateMany({ where: { id, role: { not: "ADMIN" } }, data: { role } });
      if (!result.count) return false;
      await tx.adminEvent.create({ data: {
        actorId: res.locals.user.id, targetId: id, action: role === "UPLOADER" ? "GRANT_UPLOADS" : "REVOKE_UPLOADS"
      } });
      return true;
    });
    if (!changed) return void res.status(404).json({ error: "No manageable user found." });
    if (role === "VIEWER") revokeUploads(id);
    res.sendStatus(204);
  });

  router.post("/videos/:id/approval", async (req, res) => {
    const id = String(req.params.id);
    const { approved, revision } = req.body ?? {};
    if (!uuid.test(id) || typeof approved !== "boolean" ||
        (revision !== undefined && (!Number.isSafeInteger(revision) || revision < 0 || revision > 2147483647))) {
      return void res.sendStatus(400);
    }
    const status = await db.$transaction(async tx => {
      const updated = await tx.video.updateMany({
        where: { id, revision, source: { state: "READY" } },
        data: { approved, revision: { increment: 1 } }
      });
      if (!updated.count) return revision === undefined ? 404 : 409;
      if (!approved) {
        await tx.videoReport.updateMany({
          where: { videoId: id, closedAt: null }, data: { closedAt: new Date() }
        });
      }
      await tx.adminEvent.create({ data: {
        actorId: res.locals.user.id, targetId: id, action: approved ? "APPROVE" : "WITHHOLD"
      } });
      return 204;
    });
    res.sendStatus(status);
  });

  router.post("/reports/:id/dismiss", async (req, res) => {
    const id = String(req.params.id);
    if (!uuid.test(id)) return void res.sendStatus(400);
    const closed = await db.$transaction(async tx => {
      const result = await tx.videoReport.updateMany({ where: { id, closedAt: null }, data: { closedAt: new Date() } });
      if (!result.count) return false;
      await tx.adminEvent.create({ data: { actorId: res.locals.user.id, action: "DISMISS_REPORT", targetId: id } });
      return true;
    });
    res.sendStatus(closed ? 204 : 409);
  });
  return router;
}
