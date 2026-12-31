import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../dist/app.js";

test("admin moderation and reporting", { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const root = await mkdtemp(join(tmpdir(), "streamx-review-"));
  process.env.MEDIA_STORAGE_DIR = root;
  const server = createApp(async () => {}, db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/auth";
  const ids = [];
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.adminEvent.deleteMany({ where: { actorId: { in: ids } } });
    await db.video.deleteMany({ where: { creatorId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
    await rm(root, { force: true, recursive: true });
  });

  async function account(role) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { id } = await db.user.create({ data: {
      email: randomUUID() + "@example.test", displayName: role, passwordHash: "unused", role,
      sessions: { create: { tokenHash, expiresAt: new Date(Date.now() + 60000) } }
    } });
    ids.push(id);
    const prefix = process.env.NODE_ENV === "production" ? "__Host-" : "";
    return { id, cookie: prefix + "streamx_session=" + token };
  }
  const admin = await account("ADMIN");
  const creator = await account("UPLOADER");
  const viewer = await account("VIEWER");
  const request = (path, user, data) => fetch(base + path, {
    method: data ? "POST" : "GET", headers: { Cookie: user?.cookie ?? "", "Content-Type": "application/json" },
    body: JSON.stringify(data)
  });
  const dashboard = async section => (await request("/admin/dashboard?section=" + section, admin)).json();
  const attemptKey = randomUUID();
  const { id } = await db.video.create({ data: {
    creatorId: creator.id, title: "Moderation test", premium: true,
    source: { create: { key: randomUUID(), byteSize: 100, mediaType: "video/mp4", state: "READY", attemptKey } }
  } });
  const approve = (approved, revision) => request("/admin/videos/" + id + "/approval", admin, { approved, revision });
  const report = (reason = "Review rights") => request("/videos/" + id + "/report", viewer, { reason });
  const dir = join(root, "hls", attemptKey);
  await mkdir(dir, { recursive: true });

  await t.test("protects pending videos, account details and every admin preview asset", async () => {
    assert.equal((await request("/admin/dashboard")).status, 401);
    assert.equal((await request("/admin/dashboard", viewer)).status, 403);
    assert.equal((await request("/admin/dashboard?page=-1", admin)).status, 400);
    assert.equal((await request("/admin/dashboard?section=invalid", admin)).status, 400);
    const users = await dashboard("users");
    assert.ok(users.items.length && users.items.every(user => !("passwordHash" in user)));
    assert.equal((await request("/admin/users/" + admin.id + "/role", admin, { role: "VIEWER" })).status, 404);
    const video = (await dashboard("pending")).items.find(v => v.id === id);
    assert.equal(video.revision, 0);
    assert.equal(video.source, undefined);
    for (const asset of ["index.m3u8", "segment-000000.ts"]) {
      await writeFile(join(dir, asset), "media");
      const path = "/admin/videos/" + id + "/hls/" + asset;
      assert.equal((await request(path, creator)).status, 403);
      assert.equal((await request(path, viewer)).status, 403);
      assert.equal(await (await request(path, admin)).text(), "media");
    }
    assert.equal((await report()).status, 404);
    assert.equal((await db.previewPlay.count({ where: { videoId: id } })), 0);
  });

  await t.test("one concurrent decision wins and duplicate reports collapse", async () => {
    const decisions = await Promise.all([approve(true, 0), approve(true, 0)]);
    assert.deepEqual(decisions.map(r => r.status).sort(), [204, 409]);
    assert.equal((await request("/videos/" + id + "/report", null, { reason: "Spam" })).status, 401);
    assert.equal((await report("   ")).status, 400);
    assert.equal((await report("x".repeat(501))).status, 400);
    for (const response of await Promise.all([report(), report()])) assert.equal(response.status, 204);
    const reports = (await dashboard("reports")).items.filter(item => item.video.id === id);
    assert.equal(reports.length, 1);
    assert.equal(reports[0].reason, "Review rights");
    assert.equal(reports[0].reporterId, undefined);
    const path = "/admin/reports/" + reports[0].id + "/dismiss";
    assert.equal((await request(path, viewer, {})).status, 403);
    assert.equal((await request(path, admin, {})).status, 204);
    assert.equal((await request(path, admin, {})).status, 409);
    assert.ok((await dashboard("published")).items.some(video => video.id === id));
  });

  await t.test("unpublishing closes reports, blocks subscribers and allows restoration", async () => {
    await db.subscription.create({ data: { userId: viewer.id, sandbox: false, expiresAt: new Date(Date.now() + 60000) } });
    const segment = "/premium/videos/" + id + "/hls/segment-000000.ts";
    assert.equal((await request(segment, viewer)).status, 200);
    assert.equal((await report()).status, 204);
    assert.equal((await approve(false, 1)).status, 204);
    assert.equal((await request(segment, viewer)).status, 404);
    assert.equal(await db.videoReport.count({ where: { videoId: id, closedAt: null } }), 0);
    assert.ok((await dashboard("withheld")).items.some(video => video.id === id));
    assert.equal((await approve(true, 2)).status, 204);
    assert.equal((await request(segment, viewer)).status, 200);
    assert.equal(await db.adminEvent.count({ where: { actorId: admin.id } }), 4);
  });
});
