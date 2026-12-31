import type { PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";

export const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function reportVideo(db: PrismaClient): RequestHandler {
  return async (req, res) => {
    const id = String(req.params.id);
    const reason = req.body?.reason;
    if (!uuid.test(id) || typeof reason !== "string" || !reason.trim() ||
        reason.includes("\0") || reason.trim().length > 500) {
      return void res.status(400).json({ error: "Enter a reason between 1 and 500 characters." });
    }
    const reporterId = res.locals.user.id;
    const status = await db.$transaction(async tx => {
      // Serialize duplicate submissions and takedowns on the same video.
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT v.id FROM "Video" v JOIN "VideoSource" s ON s."videoId" = v.id
        WHERE v.id = ${id}::uuid AND v.approved AND s.state = 'READY' FOR UPDATE OF v`;
      if (!rows.length) return 404;
      const existing = await tx.videoReport.findFirst({ where: { videoId: id, reporterId, closedAt: null } });
      if (!existing) {
        await tx.videoReport.create({ data: { videoId: id, reporterId, reason: reason.trim() } });
      }
      return 204;
    });
    res.sendStatus(status);
  };
}
