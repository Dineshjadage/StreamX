import { responseHeaders, writePolicy } from "./httpPolicy.js";
import { liveService } from "./live.js";
import express from "express";

import type { PrismaClient } from "@prisma/client";
import { authRouter } from "./auth.js";

export function createApp(checkDatabase: () => Promise<void>, db?: PrismaClient) {
  const app = express();
  app.disable("x-powered-by");
  app.use(responseHeaders);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.get("/ready", async (_req, res) => {
    try {
      await checkDatabase();
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "unavailable" });
    }
  });

  if (db) {
    const live = liveService(db);
    app.locals.shutdownLive = live.shutdown;
    app.use("/auth", writePolicy(), authRouter(db, live));
  }
  return app;
}
