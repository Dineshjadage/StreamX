import { PrismaClient } from "@prisma/client";
import { createApp } from "./app.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const port = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535");
}

const serveSite = process.argv.includes("--site");
if (serveSite) process.env.NODE_ENV = "production";
const db = new PrismaClient();
const app = createApp(async () => {
  await db.$queryRaw`SELECT 1`;
}, db);

// Keep API routes first, including streaming uploads that must bypass web body limits.
if (serveSite) {
  const web = new URL("../../web/build/handler.js", import.meta.url);
  const { handler } = await import(web.href);
  app.use(handler);
}

const server = app.listen(port, () => console.log(`StreamX API listening on port ${port}`));
function shutdown() {
  app.locals.shutdownLive();
  server.close(async () => { await db.$disconnect(); });
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
