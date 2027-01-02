import type { Prisma, PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";
import { newestFirst, pagination, pageSize } from "./pagination.js";
import { uuid } from "./reports.js";

const visible = { approved: true, premium: false, source: { state: "READY" } } as const;

export function catalog(db: PrismaClient): RequestHandler {
  return async (req, res) => {
    const paging = pagination(req.query.page);
    const { q = "", category = "", saved = "false", categories = "true" } = req.query;
    if (!paging || typeof q !== "string" || q.length > 200 || q.includes("\0") ||
        typeof category !== "string" || category.length > 40 || category.includes("\0") ||
        (categories !== "true" && categories !== "false") ||
        (saved !== "true" && saved !== "false")) return void res.sendStatus(400);

    const user = res.locals.user;
    if (saved === "true" && !user) return void res.sendStatus(401);
    const savedBy = { some: { userId: user?.id } };
    // Match literal search terms, including SQL pattern characters.
    const match = { contains: q.trim().replace(/[\\%_]/g, "\\$&"), mode: "insensitive" } as const;
    const where: Prisma.VideoWhereInput = {
      ...visible,
      ...(saved === "true" && { savedBy }),
      ...(category && { category }),
      ...(q.trim() && { OR: [{ title: match }, { category: match }, { creator: { displayName: match } }] })
    };
    const { page, take, skip } = paging;
    const filtered = Boolean(q.trim() || category);
    const savedOnly = saved === "true";
    const includeCategories = categories === "true";
    // Unfiltered totals are already available from the facets or the saved count.
    const needCount = filtered || (!includeCategories && !savedOnly);
    const [videos, count, groups, savedCount] = await Promise.all([
      db.video.findMany({
        where, take, skip, orderBy: [...newestFirst],
        select: {
          id: true, title: true, category: true, creator: { select: { displayName: true } },
          savedBy: user && !savedOnly ? { where: { userId: user.id }, select: { videoId: true } } : false
        }
      }),
      needCount ? db.video.count({ where }) : undefined,
      includeCategories ? db.video.groupBy({
        by: ["category"], where: visible, orderBy: { category: "asc" }, _count: true
      }) : undefined,
      user ? db.video.count({ where: { ...visible, savedBy } }) : 0
    ]);
    const total = count ?? (savedOnly ? savedCount : groups?.reduce((sum, group) => sum + group._count, 0) ?? 0);
    res.json({
      page, pageSize, total, savedCount, role: user?.role ?? null,
      categories: groups?.map(group => group.category),
      videos: videos.map(({ creator, savedBy, ...video }) => ({
        ...video, creator: creator.displayName, saved: savedOnly || Boolean(savedBy?.length)
      }))
    });
  };
}

export function saveVideo(db: PrismaClient): RequestHandler {
  return async (req, res) => {
    const videoId = String(req.params.id);
    const userId = res.locals.user.id;
    const saved = req.body?.saved;
    if (!uuid.test(videoId) || typeof saved !== "boolean") return void res.sendStatus(400);
    if (saved) {
      const video = await db.video.findFirst({ where: { id: videoId, ...visible }, select: { id: true } });
      if (!video) return void res.sendStatus(404);
      await db.savedVideo.createMany({ data: [{ userId, videoId }], skipDuplicates: true });
    } else {
      await db.savedVideo.deleteMany({ where: { userId, videoId } });
    }
    res.sendStatus(204);
  };
}
