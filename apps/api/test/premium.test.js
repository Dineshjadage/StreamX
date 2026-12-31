import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../dist/app.js";

test("premium access lifecycle", { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const root = await mkdtemp(join(tmpdir(), "streamx-premium-"));
  process.env.MEDIA_STORAGE_DIR = root;
  process.env.STREAMX_TEST_CHECKOUT = "true";
  const servers = [];
  async function start(mode) {
    process.env.NODE_ENV = mode;
    const server = createApp(async () => {}, db).listen(0, "127.0.0.1");
    servers.push(server);
    await once(server, "listening");
    return "http://127.0.0.1:" + server.address().port + "/auth";
  }
  const base = await start("test");
  const production = await start("production");
  const email = randomUUID() + "@example.test";
  const creatorId = randomUUID();
  const videoId = randomUUID();
  const attemptKey = randomUUID();
  t.after(async () => {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    await db.adminEvent.deleteMany({ where: { targetId: videoId } });
    await db.video.deleteMany({ where: { creatorId } });
    await db.user.deleteMany({ where: { OR: [{ id: creatorId }, { email }] } });
    await db.$disconnect();
    await rm(root, { force: true, recursive: true });
  });
  await mkdir(join(root, "hls", attemptKey), { recursive: true });
  for (const asset of ["index.m3u8", "segment-000000.ts"]) {
    await writeFile(join(root, "hls", attemptKey, asset), "test");
  }
  const creator = await db.user.create({ data: {
    id: creatorId, role: "UPLOADER", email: "creator-" + email, displayName: "Creator", passwordHash: "unused"
  } });
  const video = await db.video.create({ data: {
    id: videoId, creatorId: creator.id, title: "Premium video", premium: true,
    source: { create: { key: randomUUID(), byteSize: 100, mediaType: "video/mp4", state: "READY", attemptKey } }
  } });
  const account = { email, displayName: "Subscriber", password: "a long test password" };
  const post = (url, cookie = "", data = {}) => fetch(url, {
    method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(data)
  });
  const { user } = await (await post(base + "/register", "", account)).json();
  const login = async host => (await post(host + "/login", "", account)).headers.get("set-cookie").split(";")[0];
  const cookie = await login(base);
  const prodCookie = await login(production);
  const path = "/premium/videos/" + video.id + "/hls/";
  async function verify(status, host = base, session = cookie) {
    for (const name of ["index.m3u8", "segment-000000.ts"]) {
      const response = await fetch(host + path + name, { headers: { Cookie: session } });
      assert.equal(response.status, status);
      await response.text();
    }
  }
  const subscribe = () => post(base + "/premium/subscribe", cookie);
  const where = { userId: user.id };
  await verify(401, base, "");
  await verify(403);
  assert.equal((await subscribe()).status, 204);
  const first = await db.subscription.findUniqueOrThrow({ where });
  await subscribe();
  assert.deepEqual((await db.subscription.findUniqueOrThrow({ where })).expiresAt, first.expiresAt);
  await verify(404);
  await db.video.update({ where: { id: video.id }, data: { approved: true } });
  await verify(200);
  await verify(403, production, prodCookie);
  assert.equal((await post(production + "/premium/subscribe", prodCookie)).status, 404);
  assert.equal((await post(base + "/premium/cancel", cookie)).status, 204);
  await verify(403);
  await subscribe();
  await verify(200);
  await db.subscription.update({ where, data: { expiresAt: new Date(0) } });
  await verify(403);

  await t.test("test checkout cannot replace or cancel a real grant", async () => {
    await db.subscription.update({ where, data: { sandbox: false } });
    assert.equal((await subscribe()).status, 409);
    assert.equal((await post(base + "/premium/cancel", cookie)).status, 409);
    const response = await fetch(base + "/premium", { headers: { Cookie: cookie } });
    const plan = await response.json();
    assert.equal(plan.active, false);
    assert.equal(plan.sandbox, false);
  });

  await t.test("only approved public media is browsable and playable", async () => {
    const approval = approved => post(base + "/admin/videos/" + video.id + "/approval", cookie, { approved });
    const checkPublic = async visible => {
      const list = await (await fetch(base + "/catalog")).json();
      assert.equal(list.videos.some(row => row.id === video.id), visible);
      for (const asset of ["index.m3u8", "segment-000000.ts", "poster.jpg"]) {
        const result = await fetch(base + "/catalog/" + video.id + "/hls/" + asset);
        assert.equal(result.status, visible ? 200 : 404);
        await result.arrayBuffer();
      }
    };
    await writeFile(join(root, "hls", attemptKey, "poster.jpg"), "thumbnail");
    await checkPublic(false);
    await db.video.update({ where: { id: video.id }, data: { premium: false, approved: false } });
    assert.equal((await approval(true)).status, 403);
    await checkPublic(false);
    await db.user.update({ where: { id: user.id }, data: { role: "ADMIN" } });
    assert.equal((await approval(true)).status, 204);
    await checkPublic(true);
    assert.equal((await approval(false)).status, 204);
    await checkPublic(false);
  });
});
