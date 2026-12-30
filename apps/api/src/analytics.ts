import type { PrismaClient } from "@prisma/client";
import type { Router, RequestHandler } from "express";

export function mountAnalytics(router: Router, db: PrismaClient, creator: RequestHandler) {
  router.post("/studio/videos/:id/preview", creator, async (req, res) => {
    const id = String(req.params.id);
    const { playId, watchedMs } = req.body ?? {};
    const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
    if (!uuid.test(id) || typeof playId !== "string" || !uuid.test(playId) ||
        !Number.isInteger(watchedMs) || watchedMs < 1 || watchedMs > 86400000) {
      res.sendStatus(400);
      return;
    }
    // Keep cumulative progress monotonic across duplicate or reordered reports.
    const count = await db.$executeRaw`
      INSERT INTO "PreviewPlay" ("videoId", "playId", "watchedMs")
      SELECT v.id, ${playId}::uuid, ${watchedMs}::integer
      FROM "Video" v JOIN "VideoSource" s ON s."videoId" = v.id
      WHERE v.id = ${id}::uuid AND v."creatorId" = ${res.locals.user.id}::uuid AND s.state = 'READY'
      ON CONFLICT ("videoId", "playId") DO UPDATE
      SET "watchedMs" = GREATEST("PreviewPlay"."watchedMs", EXCLUDED."watchedMs")`;
    res.sendStatus(count ? 204 : 404);
  });

}
