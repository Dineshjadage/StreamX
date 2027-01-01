import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import express, { type RequestHandler, type Router } from "express";
import type { PrismaClient } from "@prisma/client";
import { rateLimit } from "express-rate-limit";

const idleMs = 20_000;
const maxStreams = 4;

function encode(directory: string) {
  return spawn("ffmpeg", [
    "-nostdin", "-v", "error", "-protocol_whitelist", "pipe", "-f", "webm",
    "-analyzeduration", "500000", "-probesize", "65536", "-threads", "2", "-i", "pipe:0",
    "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1",
    "-vf", "scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p",
    "-threads", "2", "-r", "24", "-g", "48", "-sc_threshold", "0", "-maxrate", "2400k", "-bufsize", "4800k",
    "-c:a", "aac", "-ac", "2", "-b:a", "96k", "-f", "hls", "-hls_time", "2",
    "-hls_list_size", "6", "-hls_delete_threshold", "3", "-hls_flags", "delete_segments+temp_file",
    "-hls_segment_filename", "part-%08d.ts", "index.m3u8"
  ], { cwd: directory, stdio: ["pipe", "ignore", "ignore"] });
}

interface Broadcast {
  id: string;
  creatorId: string;
  creator: string;
  session: string;
  title: string;
  directory: string;
  encoder: ReturnType<typeof encode>;
  timeout: NodeJS.Timeout;
  sequence: number;
  writing: boolean;
  ready: boolean;
}

// Each encoder and its rolling playlist belong to one API process.
export function liveService(db: PrismaClient) {
  const streams = new Map<string, Broadcast>();
  const all = () => Array.from(streams.values());
  let closing = false;

  function end(stream: Broadcast) {
    if (!streams.delete(stream.id)) return;
    clearTimeout(stream.timeout);
    stream.encoder.stdin.destroy();
    stream.encoder.kill("SIGKILL");
  }

  async function ready(stream: Broadcast) {
    if (!stream.ready) {
      // Give new players a three-segment window before advertising the stream.
      const playlist = await readFile(join(stream.directory, "index.m3u8"), "utf8").catch(() => "");
      if ((playlist.match(/#EXTINF:/g)?.length ?? 0) >= 3) stream.ready = true;
    }
    return stream.ready && streams.has(stream.id);
  }

  function mountIngest(router: Router, creator: RequestHandler) {
    router.post("/live/:id/chunks/:sequence", creator, (req, res, next) => {
      const stream = streams.get(String(req.params.id));
      if (!stream || stream.session !== res.locals.session) return void res.sendStatus(404);
      if (!req.is("video/webm")) return void res.sendStatus(415);
      next();
    }, express.raw({ type: "video/webm", limit: "2mb", inflate: false }), async (req, res) => {
      const stream = streams.get(String(req.params.id));
      if (!stream || stream.session !== res.locals.session) return void res.sendStatus(404);
      if (!req.body?.length) return void res.sendStatus(400);
      if (stream.writing || String(stream.sequence) !== req.params.sequence) return void res.sendStatus(409);

      // Preserve WebM byte order, accepting the next chunk only after the pipe drains.
      stream.writing = true;
      try {
        await new Promise<void>((resolve, reject) => {
          stream.encoder.stdin.write(req.body, error => error ? reject(error) : resolve());
        });
        if (!streams.has(stream.id)) return void res.sendStatus(410);
        stream.sequence++;
        stream.timeout.refresh();
        res.json({ ready: await ready(stream) });
      } catch {
        end(stream);
        res.sendStatus(410);
      } finally {
        stream.writing = false;
      }
    });
  }

  function mountRoutes(router: Router, creator: RequestHandler) {
    router.post("/live", creator, rateLimit({ limit: 12, windowMs: 60_000 }), async (req, res) => {
      const title = req.body?.title;
      if (typeof title !== "string" || !title.trim() || title.trim().length > 120 || title.includes("\0")) {
        return void res.status(400).json({ error: "Enter a title of up to 120 characters." });
      }
      const user = res.locals.user;
      const directory = await mkdtemp(join(tmpdir(), "streamx-live-"));
      // Recheck capacity after the async allocation so simultaneous starts cannot bypass it.
      const duplicate = all().some(s => s.creatorId === user.id);
      if (duplicate || closing || streams.size >= maxStreams) {
        await rm(directory, { recursive: true, force: true });
        return void res.status(duplicate ? 409 : 503).json({
          error: duplicate ? "You already have a broadcast running." : "All broadcast slots are busy."
        });
      }
      const encoder = encode(directory);
      const stream: Broadcast = {
        id: randomUUID(), creatorId: user.id, creator: user.displayName, session: res.locals.session,
        title: title.trim(), directory, encoder, sequence: 0, writing: false, ready: false,
        timeout: setTimeout(() => end(stream), idleMs).unref()
      };
      streams.set(stream.id, stream);
      encoder.stdin.on("error", () => end(stream));
      encoder.on("error", () => end(stream));
      encoder.once("close", () => {
        end(stream);
        void rm(directory, { recursive: true, force: true, maxRetries: 3 })
          .catch(() => console.warn("Could not clean up live media for", stream.id));
      });
      try {
        await once(encoder, "spawn");
        res.status(201).json({ id: stream.id });
      } catch {
        res.status(503).json({ error: "Live encoding is unavailable." });
      }
    });

    router.get("/live", async (_req, res) => {
      const list = all();
      await Promise.all(list.map(ready));
      res.json({ streams: list.filter(s => s.ready && streams.has(s.id))
        .map(({ id, title, creator }) => ({ id, title, creator })) });
    });

    router.get("/live/:id/hls/:asset", async (req, res) => {
      const stream = streams.get(String(req.params.id));
      const asset = String(req.params.asset);
      if (!stream || !/^(?:index\.m3u8|part-\d{8,}\.ts)$/.test(asset) || !await ready(stream)) {
        return void res.sendStatus(404);
      }
      res.type(asset.endsWith(".ts") ? "video/mp2t" : "application/vnd.apple.mpegurl");
      res.sendFile(asset, { root: stream.directory, cacheControl: false, lastModified: false }, error => {
        if (!error) return;
        if (res.headersSent) res.destroy();
        else res.sendStatus(404);
      });
    });

    router.post("/live/:id/stop", creator, async (req, res) => {
      const stream = streams.get(String(req.params.id));
      const user = res.locals.user;
      if (!stream || (stream.creatorId !== user.id && user.role !== "ADMIN")) return void res.sendStatus(404);
      if (stream.creatorId !== user.id) {
        await db.adminEvent.create({ data: { actorId: user.id, targetId: stream.id, action: "STOP_LIVE" } });
      }
      end(stream);
      res.sendStatus(204);
    });
  }

  return {
    mountIngest, mountRoutes,
    logout(session: string) { all().filter(s => s.session === session).forEach(end); },
    revoke(id: string) { all().filter(s => s.creatorId === id.toLowerCase()).forEach(end); },
    shutdown() { closing = true; all().forEach(end); }
  };
}
