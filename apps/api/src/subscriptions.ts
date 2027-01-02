import { newestFirst, pagination, pageSize } from "./pagination.js";
import { playback } from "./hls.js";
import type { PrismaClient } from "@prisma/client";
import { Router } from "express";

export function subscriptions(db: PrismaClient) {
  const router = Router();
  const sandbox = process.env.NODE_ENV !== "production" && process.env.STREAMX_TEST_CHECKOUT === "true";

  router.get("/", async (req, res) => {
    const paging = pagination(req.query.page);
    if (!paging) return void res.sendStatus(400);
    const { page, take, skip } = paging;
    const where = { approved: true, premium: true, source: { state: "READY" } } as const;
    const [subscription, total, videos] = await Promise.all([
      db.subscription.findUnique({ where: { userId: res.locals.user.id } }),
      db.video.count({ where }),
      db.video.findMany({
        where, take, skip,
        select: { id: true, title: true, creator: { select: { displayName: true } } },
        orderBy: [...newestFirst]
      })
    ]);
    const active = subscription && (!subscription.sandbox || sandbox) &&
      !subscription.cancelledAt && subscription.expiresAt > new Date();
    res.json({ page, pageSize, total, active: Boolean(active), expiresAt: active ? subscription.expiresAt : null, sandbox: sandbox && (subscription?.sandbox ?? true), videos });
  });

  router.post("/subscribe", async (_req, res) => {
    if (!sandbox) return void res.sendStatus(404);
    const expiresAt = new Date(Date.now() + 30 * 86400000);
    // Repeated checkout requests cannot extend an active term or replace a paid grant.
    const changed = await db.$executeRaw`
      INSERT INTO "Subscription" ("userId", "expiresAt", "sandbox")
      VALUES (${res.locals.user.id}::uuid, ${expiresAt}, true)
      ON CONFLICT ("userId") DO UPDATE SET "expiresAt" = EXCLUDED."expiresAt", "cancelledAt" = NULL
      WHERE "Subscription"."sandbox" AND
        ("Subscription"."expiresAt" <= NOW() OR "Subscription"."cancelledAt" IS NOT NULL)`;
    if (!changed) {
      const existing = await db.subscription.findUnique({ where: { userId: res.locals.user.id } });
      if (!existing?.sandbox || existing.cancelledAt || existing.expiresAt <= new Date()) {
        res.status(409).json({ error: "This account cannot start a test membership." });
        return;
      }
    }
    res.sendStatus(204);
  });

  router.post("/cancel", async (_req, res) => {
    if (!sandbox) return void res.sendStatus(404);
    const result = await db.subscription.updateMany({
      where: { userId: res.locals.user.id, sandbox: true, cancelledAt: null },
      data: { cancelledAt: new Date() }
    });
    if (!result.count && await db.subscription.findFirst({ where: { userId: res.locals.user.id, sandbox: false } })) {
      res.status(409).json({ error: "Test checkout cannot cancel this membership." });
      return;
    }
    res.sendStatus(204);
  });

  router.get("/videos/:id/hls/:asset", async (_req, res, next) => {
    const grant = await db.subscription.findFirst({
      where: {
        userId: res.locals.user.id, expiresAt: { gt: new Date() }, cancelledAt: null,
        ...(sandbox ? {} : { sandbox: false })
      }
    });
    if (!grant) return void res.sendStatus(403);
    next();
  }, playback(db, "premium"));
  return router;
}
