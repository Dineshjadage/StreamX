import { randomUUID } from "node:crypto";
import { mkdir, open, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { PrismaClient } from "@prisma/client";
import type { RequestHandler } from "express";

export function uploadVideo(db: PrismaClient): RequestHandler {
  const directory = resolve(process.env.MEDIA_STORAGE_DIR || "private-media");
  const limit = Number(process.env.MAX_UPLOAD_BYTES ?? 100 * 1024 * 1024);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 2147483647) {
    throw new Error("MAX_UPLOAD_BYTES must be a positive 32-bit integer.");
  }

  return async (req, res) => {
    if (!req.is("video/mp4")) {
      res.status(415).json({ error: "Send MP4 file bytes with Content-Type video/mp4." });
      return;
    }
    const title = typeof req.query.title === "string" && req.query.title.trim();
    if (!title || title.length > 200) {
      res.status(400).json({ error: "Supply a title of 1–200 characters." });
      return;
    }
    if (Number(req.headers["content-length"]) > limit) {
      res.status(413).json({ error: "Upload exceeds the size limit." });
      return;
    }

    const category = typeof req.query.category === "string" ? req.query.category.trim() : "";
    if (category.length > 40 || category.includes("\0") || title.includes("\0")) {
      res.status(400).json({ error: "Check the video title and category (up to 40 characters)." });
      return;
    }
    const key = randomUUID();
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const path = join(directory, key);
    const file = await open(path, "wx", 0o600);
    let saved = false;
    try {
      let bytes = 0;
      const header = Buffer.alloc(16);
      try {
        for await (const chunk of req.iterator({ destroyOnReturn: false })) {
          if (bytes + chunk.length > limit) {
            req.resume();
            res.status(413).json({ error: "Upload exceeds the size limit." });
            return;
          }
          if (bytes < header.length) chunk.copy(header, bytes, 0, Math.min(chunk.length, header.length - bytes));
          bytes += chunk.length;
          await file.writeFile(chunk);
        }
        const boxSize = header.readUInt32BE(0);
        if (bytes < 16 || header.toString("ascii", 4, 8) !== "ftyp" || boxSize < 16 || boxSize > bytes) {
          res.status(415).json({ error: "Expected an MP4 file-type header." });
          return;
        }
        await file.sync();
      } finally {
        await file.close();
      }

      const video = await db.video.create({
        data: { title, category: category || "General", premium: req.query.premium === "true", creatorId: res.locals.user.id, source: { create: { key, byteSize: bytes, mediaType: "video/mp4" } } },
        select: { id: true, title: true, createdAt: true }
      });
      saved = true;
      res.status(201).json({ video });
    } finally {
      if (!saved) await rm(path, { force: true });
    }
  };
}
