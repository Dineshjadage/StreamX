import { playback } from "./hls.js";
import type { PrismaClient } from "@prisma/client";
import { Router } from "express";

export function subscriptions(db: PrismaClient) {
  const router = Router();
  const sandbox = process.env.NODE_ENV !== "production" && process.env.STREAMX_TEST_CHECKOUT === "true";

  router.get("/", async (_req, res) => {
    const subscription = await db.subscription.findUnique({ where: { userId: res.locals.user.id } });
    const active = subscription && (!subscription.sandbox || sandbox) &&
      !subscription.cancelledAt && subscription.expiresAt > new Date();
    const videos = await db.video.findMany({
      where: { approved: true, premium: true, source: { state: "READY" } },
      select: { id: true, title: true, creator: { select: { displayName: true } } },
      orderBy: { createdAt: "desc" }
    });
    res.json({ active: Boolean(active), expiresAt: active ? subscription.expiresAt : null, sandbox, videos });
  });

  router.post("/subscribe", async (_req, res) => {
    if (!sandbox) return void res.sendStatus(404);
    const expiresAt = new Date(Date.now() + 30 * 86400000);
    // Repeated checkout requests cannot extend an active term or replace a paid grant.
    await db.$executeRaw`
      INSERT INTO "Subscription" ("userId", "expiresAt", "sandbox")
      VALUES (${res.locals.user.id}::uuid, ${expiresAt}, true)
      ON CONFLICT ("userId") DO UPDATE SET "expiresAt" = EXCLUDED."expiresAt", "cancelledAt" = NULL
      WHERE "Subscription"."sandbox" AND
        ("Subscription"."expiresAt" <= NOW() OR "Subscription"."cancelledAt" IS NOT NULL)`;
    res.sendStatus(204);
  });

  router.post("/cancel", async (_req, res) => {
    if (!sandbox) return void res.sendStatus(404);
    await db.subscription.updateMany({
      where: { userId: res.locals.user.id, sandbox: true, cancelledAt: null },
      data: { cancelledAt: new Date() }
    });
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
