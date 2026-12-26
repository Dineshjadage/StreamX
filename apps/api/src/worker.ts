import { PrismaClient } from "@prisma/client";
import { setTimeout as sleep } from "node:timers/promises";
import { processNext } from "./hls.js";

const db = new PrismaClient();
let stopping = false;
process.once("SIGTERM", () => { stopping = true; });
process.once("SIGINT", () => { stopping = true; });
try {
  while (!stopping) {
    if (!await processNext(db)) await sleep(2000);
  }
} finally {
  await db.$disconnect();
}
