import type { PrismaClient } from "@prisma/client";
import type { Router, RequestHandler } from "express";
import { playback } from "./hls.js";
import { uploadVideo } from "./upload.js";

export function mountVideoRoutes(router: Router, db: PrismaClient, creator: RequestHandler) {
  router.get("/catalog", async (_req, res) => {
    const videos = await db.video.findMany({
      where: { approved: true, premium: false, source: { state: "READY" } },
      orderBy: { createdAt: "desc" },
      select: { id: true, title: true, category: true, creator: { select: { displayName: true } } }
    });
    res.json({ videos: videos.map(video => ({ ...video, creator: video.creator.displayName })) });
  });
  router.get("/catalog/:id/hls/:asset", playback(db, "public"));
  router.post("/studio/videos", creator, uploadVideo(db));

  router.get("/studio/videos/:id/hls/:asset", creator, playback(db));

  router.get("/studio/videos", creator, async (_req, res) => {
    const videos = await db.video.findMany({
      where: { creatorId: res.locals.user.id }, orderBy: { createdAt: "desc" },
      select: { id: true, title: true, premium: true, approved: true, revision: true, createdAt: true, source: { select: { state: true } } }
    });
    const stats = await db.previewPlay.groupBy({
      by: ["videoId"],
      where: { video: { creatorId: res.locals.user.id } },
      _sum: { watchedMs: true },
      _count: true
    });
    const totals = new Map(stats.map(row => [row.videoId, row]));
    res.json({ videos: videos.map(video => {
      const stat = totals.get(video.id);
      return { ...video, views: stat?._count ?? 0, watchedMs: stat?._sum.watchedMs ?? 0 };
    }) });
  });

}
