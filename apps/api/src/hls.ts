import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import { promisify } from "node:util";
import type { PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";

const run = promisify(execFile);
const mediaRoot = () => resolve(process.env.MEDIA_STORAGE_DIR || "private-media");
const timeout = 10 * 60 * 1000;
const maxAttempts = 3;

export async function processNext(db: PrismaClient, videoId?: string) {
  const eligible = { videoId, OR: [
    { state: "QUEUED" as const },
    { state: "PROCESSING" as const, leaseUntil: { lt: new Date() } }
  ] };
  const job = await db.videoSource.findFirst({ where: eligible, orderBy: { videoId: "asc" } });
  if (!job) return false;
  const attemptKey = randomUUID();
  const claim = { ...eligible, videoId: job.videoId, attemptKey: job.attemptKey };
  if (job.attempts >= maxAttempts) {
    await db.videoSource.updateMany({ where: claim, data: { state: "FAILED", leaseUntil: null } });
    return true;
  }
  const claimed = await db.videoSource.updateMany({ where: claim, data: {
    state: "PROCESSING", attemptKey, attempts: { increment: 1 }, leaseUntil: new Date(Date.now() + timeout + 60000)
  } });
  if (!claimed.count) return true;

  const dir = join(mediaRoot(), "hls", attemptKey);
  const owner = { videoId: job.videoId, attemptKey, state: "PROCESSING" as const };
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "file",
      "-f", "mov", "-enable_drefs", "0", "-threads", "2", "-i", join(mediaRoot(), job.key),
      "-map", "0:v:0", "-map", "0:a:0?", "-map_metadata", "-1", "-c:v", "libx264", "-threads", "2",
      "-vf", "scale=w='min(1280,iw)':h='min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-ac", "2",
      "-force_key_frames", "expr:gte(t,n_forced*4)", "-f", "hls", "-hls_time", "4", "-hls_playlist_type", "vod",
      "-hls_segment_filename", "segment-%06d.ts", "index.m3u8"], { cwd: dir, timeout, killSignal: "SIGKILL" });
  } catch {
    await rm(dir, { recursive: true, force: true });
    await db.videoSource.updateMany({ where: owner, data: {
      state: job.attempts + 1 >= maxAttempts ? "FAILED" : "QUEUED", leaseUntil: null
    } });
    return true;
  }
  // A missing thumbnail must not discard a playable stream.
  try {
    await run("ffmpeg", ["-nostdin", "-loglevel", "error", "-i", "segment-000000.ts",
      "-frames:v", "1", "-vf", "scale=960:-2", "-threads", "1", "poster.jpg"],
      { cwd: dir, timeout: 15000, killSignal: "SIGKILL" });
  } catch {
    console.warn("Thumbnail unavailable for video", job.videoId);
  }
  const published = await db.videoSource.updateMany({ where: owner, data: { state: "READY", leaseUntil: null } });
  if (!published.count) await rm(dir, { recursive: true, force: true });
  return true;
}

export function playback(db: PrismaClient, audience: "owner" | "premium" | "public" | "admin" = "owner"): RequestHandler {
  return async (req, res) => {
    const id = String(req.params.id);
    const asset = String(req.params.asset);
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id) ||
        !(audience === "public" && asset === "poster.jpg") && !/^(?:index\.m3u8|segment-\d{6,}\.ts)$/.test(asset)) {
      res.sendStatus(404);
      return;
    }
    if (audience === "admin" && res.locals.user?.role !== "ADMIN") return void res.sendStatus(403);
    const video = audience === "admin" ? undefined
      : audience === "owner" ? { creatorId: res.locals.user.id }
      : { premium: audience === "premium", approved: true };
    const source = await db.videoSource.findFirst({
      where: { videoId: id, state: "READY", video },
      select: { attemptKey: true }
    });
    if (!source?.attemptKey) {
      res.sendStatus(404);
      return;
    }
    if (asset === "poster.jpg") res.type("image/jpeg");
    else res.type(asset.endsWith(".ts") ? "video/mp2t" : "application/vnd.apple.mpegurl");
    res.sendFile(asset, { root: join(mediaRoot(), "hls", source.attemptKey), cacheControl: false }, error => {
      if (error) {
        if (res.headersSent) res.destroy();
        else res.sendStatus("code" in error && error.code === "ENOENT" ? 404 : 500);
      }
    });
  };
}
