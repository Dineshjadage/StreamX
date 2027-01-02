import { catalog, saveVideo } from "./catalog.js";
import type { liveService } from "./live.js";
import { mountAnalytics } from "./analytics.js";
import { subscriptions } from "./subscriptions.js";
import { mountVideoRoutes } from "./videos.js";
import { reportVideo } from "./reports.js";
import { adminRouter } from "./admin.js";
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
  if (email.length <= 254 && !email.includes("\0") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
}

function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function authRouter(db: PrismaClient, live: ReturnType<typeof liveService>) {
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

  const creator = requireRole("UPLOADER", "ADMIN");
  mountVideoRoutes(router, db, creator);
  live.mountIngest(router, creator);

  router.use((req, res, next) => {
    if (req.method === "POST" && !req.is("application/json")) {
      res.status(415).json({ error: "Send an application/json body." });
      return;
    }
    next();
  });
  router.use(express.json({ limit: "8kb" }));
  live.mountRoutes(router, creator);

  router.post("/register", limit, async (req, res) => {
    const { displayName, password } = req.body ?? {};
    const email = emailAddress(req.body?.email);
    if (!email || typeof displayName !== "string" || !displayName.trim() || displayName.includes("\0") || displayName.trim().length > 100 ||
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
    if (previous) live.logout(previous);
    res.cookie(cookie, token, { ...options, maxAge: sessionLifetime });
    res.json({ user: { id: user.id, email: user.email, displayName: user.displayName, role: user.role } });
  });

  async function loadSession(req: Request, res: express.Response) {
    const hash = readToken(req);
    if (!hash) return;
    // Filter on the current session in the user query. Never cache account roles.
    const user = await db.user.findFirst({
      where: { sessions: { some: { tokenHash: hash, expiresAt: { gt: new Date() } } } },
      select: publicUser
    });
    if (user) {
      res.locals.session = hash;
      res.locals.user = user;
    }
    return user;
  }

  function requireRole(...roles: Role[]): express.RequestHandler {
    return async (req, res, next) => {
      const user = await loadSession(req, res);
      if (!user) return void res.status(401).json({ error: "Sign in required." });
      if (!roles.includes(user.role)) return void res.status(403).json({ error: "Insufficient permissions." });
      next();
    };
  }

  router.get("/catalog", async (req, res, next) => {
    await loadSession(req, res);
    next();
  }, catalog(db));
  router.post("/saved/:id", requireRole("VIEWER", "UPLOADER", "ADMIN"), saveVideo(db));

  mountAnalytics(router, db, requireRole("UPLOADER", "ADMIN"));
  router.get("/me", requireRole("VIEWER", "UPLOADER", "ADMIN"), (_req, res) => {
    res.json({ user: res.locals.user });
  });

  router.post("/videos/:id/report", requireRole("VIEWER", "UPLOADER", "ADMIN"), reportVideo(db));
  router.use("/admin", requireRole("ADMIN"), adminRouter(db, live.revoke));
  const premium = subscriptions(db);
  router.use("/premium", requireRole("VIEWER", "UPLOADER", "ADMIN"), premium);

  router.post("/logout", async (req, res) => {
    const hash = readToken(req);
    if (hash) await db.session.deleteMany({ where: { tokenHash: hash } });
    if (hash) live.logout(hash);
    res.clearCookie(cookie, options).sendStatus(204);
  });

  router.use((error: Error & { status?: number }, _req: Request, res: express.Response, _next: express.NextFunction) => {
    if (res.headersSent) return _next(error);
    const status = error.status && [400, 413, 415].includes(error.status) ? error.status : 500;
    res.status(status).json({ error: status === 500 ? "Service unavailable." : "Invalid request body." });
  });
  return router;
}
