import { processNext } from "../dist/hls.js";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../dist/app.js";

test("private video ingestion", { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const directory = await mkdtemp(join(tmpdir(), "streamx-upload-"));
  process.env.MEDIA_STORAGE_DIR = directory;
  process.env.MAX_UPLOAD_BYTES = "4096";
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const server = createApp(async () => {}, db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const token = randomBytes(32).toString("base64url");
  const cookieName = process.env.NODE_ENV === "production" ? "__Host-streamx_session" : "streamx_session";
  const cookie = cookieName + "=" + token;
  const user = await db.user.create({ data: {
    email: randomUUID() + "@example.test", displayName: "Upload test", passwordHash: "unused",
    sessions: { create: { tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + 60000) } }
  } });
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.video.deleteMany({ where: { creatorId: user.id } });
    await db.user.delete({ where: { id: user.id } });
    await db.$disconnect();
    await rm(directory, { recursive: true, force: true });
  });
  const upload = (body, session = cookie, type = "video/mp4") => fetch(origin + "/auth/studio/videos?title=Sample", {
    method: "POST", duplex: "half", headers: { "Content-Type": type, Cookie: session }, body
  });
  const source = process.env.TEST_MP4_FIXTURE ? await readFile(process.env.TEST_MP4_FIXTURE) :
    Buffer.from("000000186674797069736f6d0000020069736f6d69736f32", "hex");

  await t.test("authorization precedes any storage write", async () => {
    assert.equal((await upload(source, "")).status, 401);
    assert.equal((await upload(source)).status, 403);
    assert.deepEqual(await readdir(directory), []);
  });
  await db.user.update({ where: { id: user.id }, data: { role: "UPLOADER" } });
  await t.test("rejects invalid type, signature and oversized fixed or streamed bodies", async () => {
    assert.equal((await upload(source, cookie, "text/plain")).status, 415);
    assert.equal((await upload(Buffer.from("invalid"))).status, 415);
    assert.equal((await upload(Buffer.alloc(4097))).status, 413);
    async function* chunks() { yield source; yield Buffer.alloc(4097); }
    assert.equal((await upload(chunks())).status, 413);
    assert.equal(await db.video.count({ where: { creatorId: user.id } }), 0);
  });
  await t.test("stores original bytes privately under the authenticated creator", async () => {
    const response = await upload(source);
    assert.equal(response.status, 201);
    const { video } = await response.json();
    assert.deepEqual(Object.keys(video).sort(), ["createdAt", "id", "title"]);
    const row = await db.video.findUniqueOrThrow({ where: { id: video.id }, include: { source: true } });
    assert.equal(row.creatorId, user.id);
    assert.equal(row.source.byteSize, source.length);
    assert.deepEqual(await readdir(directory), [row.source.key]);
    assert.deepEqual(await readFile(join(directory, row.source.key)), source);
    assert.equal((await fetch(origin + "/" + row.source.key)).status, 404);
  });
  await t.test("processes valid video and authorizes each HLS request", { skip: !process.env.TEST_MP4_FIXTURE }, async () => {
    const { id } = await db.video.findFirstOrThrow({ where: { creatorId: user.id } });
    const playlist = origin + "/auth/studio/videos/" + id + "/hls/index.m3u8";
    const headers = { Cookie: cookie };
    assert.equal((await fetch(playlist, { headers })).status, 404);
    await Promise.all([processNext(db, id), processNext(db, id)]);
    const item = await db.videoSource.findUniqueOrThrow({ where: { videoId: id } });
    assert.equal(item.attempts, 1);
    assert.equal(item.state, "READY");
    const response = await fetch(playlist, { headers });
    assert.equal(response.status, 200);
    const manifest = await response.text();
    assert.match(manifest, /#EXT-X-ENDLIST/);
    const segment = new URL(manifest.split("\n").find(line => line.endsWith(".ts")), playlist);
    assert.equal((await fetch(segment)).status, 401);
    assert.equal((await fetch(segment, { headers })).status, 200);
    await promisify(execFile)("ffmpeg", ["-v", "error", "-xerror", "-headers", "Cookie: " + cookie + "\r\n",
      "-i", playlist, "-f", "null", "-"], { timeout: 30000 });
    const playId = randomUUID();
    const report = watchedMs => fetch(origin + "/auth/studio/videos/" + id + "/preview", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ playId, watchedMs })
    });
    assert.equal((await report(-5)).status, 400);
    for (const ms of [1000, 5000, 5000, 2000]) assert.equal((await report(ms)).status, 204);
    const list = await fetch(origin + "/auth/studio/videos", { headers });
    const [video] = (await list.json()).videos;
    assert.equal(video.views, 1);
    assert.equal(video.watchedMs, 5000);
    const other = await db.user.create({ data: { email: randomUUID() + "@example.test", displayName: "Other", passwordHash: "unused" } });
    try {
      await db.video.update({ where: { id }, data: { creatorId: other.id } });
      assert.equal((await fetch(playlist, { headers })).status, 404);
      assert.equal((await fetch(segment, { headers })).status, 404);
      assert.equal((await report(6000)).status, 404);
    } finally {
      await db.video.update({ where: { id }, data: { creatorId: user.id } });
      await db.user.delete({ where: { id: other.id } });
    }
  });
  await t.test("an expired last attempt cannot publish after recovery", { skip: !process.env.TEST_MP4_FIXTURE }, async () => {
    const { video } = await (await upload(source)).json();
    const where = { videoId: video.id };
    await db.videoSource.update({ where, data: { attempts: 2 } });
    // Pause just before publication and let another worker recover the expired lease.
    const delayedWorker = db.$extends({ query: { videoSource: {
      async updateMany({ args, query }) {
        if (args.data.state === "READY") {
          await db.videoSource.update({ where, data: { leaseUntil: new Date(0) } });
          assert.equal(await processNext(db, video.id), true);
        }
        return query(args);
      }
    } } });
    await processNext(delayedWorker, video.id);
    const item = await db.videoSource.findUniqueOrThrow({ where });
    assert.equal(item.state, "FAILED");
    assert.equal(item.attempts, 3);
  });
  await t.test("stops retrying unreadable media", async () => {
    const response = await upload(Buffer.from("000000106674797069736f6d00000000", "hex"));
    const { video } = await response.json();
    for (let i = 0; i < 3; i++) assert.equal(await processNext(db, video.id), true);
    assert.equal(await processNext(db, video.id), false);
    assert.equal((await db.videoSource.findUniqueOrThrow({ where: { videoId: video.id } })).state, "FAILED");
  });
});
