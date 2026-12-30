import { subscriptions } from "./subscriptions.js";
import { playback } from "./hls.js";
import { uploadVideo } from "./upload.js";
import { createHash, randomBytes } from "node:crypto";
import { Prisma, type Role, type PrismaClient } from "@prisma/client";
import express, { type Request } from "express";
import { rateLimit } from "express-rate-limit";
import { hashPassword, verifyPassword } from "./password.js";

const publicUser = { id: true, displayName: true, email: true, role: true } as const;
const sessionLifetime = 7 * 24 * 60 * 60 * 1000;

function emailAddress(value: unknown) {
  if (typeof value !== "string") return;
  const email = value.trim().toLowerCase();
  if (email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function authRouter(db: PrismaClient) {
  const router = express.Router();
  const secure = process.env.NODE_ENV === "production";
  const cookie = secure ? "__Host-streamx_session" : "streamx_session";
  const options = { httpOnly: true, secure, sameSite: "lax", path: "/" } as const;
  const limit = rateLimit({
    windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false,
    message: { error: "Too many attempts. Try again later." }
  });

  function readToken(req: Request) {
    const prefix = cookie + "=";
    const entry = req.headers.cookie?.split(";").map(part => part.trim()).find(part => part.startsWith(prefix));
    const token = entry?.slice(prefix.length);
    return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? tokenHash(token) : undefined;
  }

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.post("/studio/videos", requireRole("UPLOADER", "ADMIN"), uploadVideo(db));

  router.use((req, res, next) => {
    if (req.method === "POST" && !req.is("application/json")) {
      res.status(415).json({ error: "Send an application/json body." });
      return;
    }
    next();
  });
  router.use(express.json({ limit: "8kb" }));

  router.post("/register", limit, async (req, res) => {
    const { displayName, password } = req.body ?? {};
    const email = emailAddress(req.body?.email);
    if (!email || typeof displayName !== "string" || !displayName.trim() || displayName.trim().length > 100 ||
        typeof password !== "string" || password.length < 12 || password.length > 128) {
      res.status(400).json({ error: "Supply an email, a display name (1–100 characters), and a password (12–128 characters)." });
      return;
    }
    try {
      const user = await db.user.create({
        data: { email, displayName: displayName.trim(), passwordHash: await hashPassword(password) },
        select: publicUser
      });
      res.status(201).json({ user });
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") throw error;
      res.status(409).json({ error: "Email already registered." });
    }
  });

  router.post("/login", limit, async (req, res) => {
    const email = emailAddress(req.body?.email);
    const password = req.body?.password;
    if (!email || typeof password !== "string" || !password.length || password.length > 128) {
      res.status(400).json({ error: "Supply a valid email and password." });
      return;
    }
    const user = await db.user.findUnique({ where: { email }, select: { ...publicUser, passwordHash: true } });
    const matches = await verifyPassword(password, user?.passwordHash);
    if (!user || !matches) {
      res.status(401).json({ error: "Invalid email or password." });
      return;
    }

    const token = randomBytes(32).toString("base64url");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + sessionLifetime);
    const previous = readToken(req);
    await db.$transaction([
      db.session.deleteMany({ where: { OR: [
        { expiresAt: { lte: now } }, ...(previous ? [{ tokenHash: previous }] : [])
      ] } }),
      db.session.create({ data: { tokenHash: tokenHash(token), userId: user.id, expiresAt } })
    ]);
    res.cookie(cookie, token, { ...options, maxAge: sessionLifetime });
    res.json({ user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role } });
  });

  function requireRole(...roles: Role[]): express.RequestHandler {
    return async (req, res, next) => {
      const hash = readToken(req);
      const session = hash && await db.session.findFirst({
        where: { tokenHash: hash, expiresAt: { gt: new Date() } }, select: { user: { select: publicUser } }
      });
      if (!session) {
        res.status(401).json({ error: "Sign in required." });
        return;
      }
      if (!roles.includes(session.user.role)) {
        res.status(403).json({ error: "Insufficient permissions." });
        return;
      }
      res.locals.user = session.user;
      next();
    };
  }

  router.get("/me", requireRole("VIEWER", "UPLOADER", "ADMIN"), (_req, res) => {
    res.json({ user: res.locals.user });
  });

  const premium = subscriptions(db);
  router.use("/premium", requireRole("VIEWER", "UPLOADER", "ADMIN"), premium);

  router.get("/studio/videos/:id/hls/:asset", requireRole("UPLOADER", "ADMIN"), playback(db));

  router.get("/studio/videos", requireRole("UPLOADER", "ADMIN"), async (_req, res) => {
    const videos = await db.video.findMany({
      where: { creatorId: res.locals.user.id }, orderBy: { createdAt: "desc" },
      select: { id: true, title: true, premium: true, createdAt: true, source: { select: { state: true } } }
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

  router.post("/studio/videos/:id/preview", requireRole("UPLOADER", "ADMIN"), async (req, res) => {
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

  router.post("/admin/users/:id/role", requireRole("ADMIN"), async (req, res) => {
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

  router.post("/logout", async (req, res) => {
    const hash = readToken(req);
    if (hash) await db.session.deleteMany({ where: { tokenHash: hash } });
    res.clearCookie(cookie, options).sendStatus(204);
  });

  router.use((error: Error & { status?: number }, _req: Request, res: express.Response, _next: express.NextFunction) => {
    const status = error.status === 413 || error.status === 400 ? error.status : 500;
    res.status(status).json({ error: status === 500 ? "Authentication service unavailable." : "Invalid request body." });
  });
  return router;
}
