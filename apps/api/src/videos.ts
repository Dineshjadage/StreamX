import type { PrismaClient } from "@prisma/client";
import type { Router, RequestHandler } from "express";
import { playback } from "./hls.js";
import { uploadVideo } from "./upload.js";
import { newestFirst, pagination, pageSize } from "./pagination.js";

export function mountVideoRoutes(router: Router, db: PrismaClient, creator: RequestHandler) {
  router.get("/catalog/:id/hls/:asset", playback(db, "public"));
  router.post("/studio/videos", creator, uploadVideo(db));
  router.get("/studio/videos/:id/hls/:asset", creator, playback(db));

  router.get("/studio/videos", creator, async (req, res) => {
    const paging = pagination(req.query.page);
    if (!paging) return void res.sendStatus(400);
    const { page, skip, take } = paging;
    const where = { creatorId: res.locals.user.id };
    const [videos, total, summary] = await Promise.all([
      db.video.findMany({
        where, skip, take, orderBy: [...newestFirst],
        select: { id: true, title: true, premium: true, approved: true, revision: true, createdAt: true, source: { select: { state: true } } }
      }),
      db.video.count({ where }),
      db.previewPlay.aggregate({ where: { video: where }, _sum: { watchedMs: true }, _count: true })
    ]);
    const stats = await db.previewPlay.groupBy({
      by: ["videoId"], where: { videoId: { in: videos.map(video => video.id) } },
      _sum: { watchedMs: true }, _count: true
    });
    const totals = new Map(stats.map(row => [row.videoId, row]));
    res.json({
      page, pageSize, total, views: summary._count, watchedMs: summary._sum.watchedMs ?? 0,
      videos: videos.map(video => {
        const stat = totals.get(video.id);
        return { ...video, views: stat?._count ?? 0, watchedMs: stat?._sum.watchedMs ?? 0 };
      })
    });
  });
}
