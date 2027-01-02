import assert from "node:assert/strict";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../dist/app.js";

test("catalog, account saves and creator pagination", { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const server = createApp(async () => {}, db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/auth";
  const ids = [];
  const category = randomUUID();
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    await db.video.deleteMany({ where: { creatorId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  async function account(role) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { id } = await db.user.create({ data: {
      role, email: randomUUID() + "@example.test", displayName: role, passwordHash: "unused",
      sessions: { create: { tokenHash, expiresAt: new Date(Date.now() + 120000) } }
    } });
    ids.push(id);
    return { id, cookie: (process.env.NODE_ENV === "production" ? "__Host-" : "") + "streamx_session=" + token };
  }

  const owner = await account("UPLOADER");
  const viewer = await account("VIEWER");
  const get = (path, user) => fetch(base + path, { headers: { Cookie: user?.cookie ?? "" } });
  const save = (user, id, saved) => fetch(base + "/saved/" + id, {
    method: "POST", headers: { Cookie: user?.cookie ?? "", "Content-Type": "application/json" },
    body: JSON.stringify({ saved })
  });
  const videos = Array.from({ length: 44 }, (_, i) => ({
    id: randomUUID(), title: i === 0 ? "Hidden gem 50%" : "Clip " + i, category,
    creatorId: owner.id, createdAt: new Date(2020, 0, i + 1),
    approved: i !== 43, premium: i >= 22 && i < 43
  }));
  await db.video.createMany({ data: videos });
  await db.videoSource.createMany({ data: videos.map(({ id }, i) => ({
    key: randomUUID(), mediaType: "video/mp4", byteSize: 512, videoId: id, state: i === 21 ? "FAILED" : "READY"
  })) });
  const path = "/catalog?category=" + category;
  const firstId = videos[0].id;

  await t.test("filters before paging and never lists failed, withheld or premium videos publicly", async () => {
    const first = await (await get(path)).json();
    const last = await (await get(path + "&page=2")).json();
    assert.equal(first.total, 21);
    assert.ok(first.categories.includes(category));
    const compact = await (await get(path + "&categories=false")).json();
    assert.equal(compact.categories, undefined);
    assert.deepEqual(compact.videos, first.videos);
    assert.equal(compact.total, first.total);
    assert.equal((await get(path + "&categories=bad")).status, 400);
    assert.equal(first.videos.length, 20);
    assert.equal(last.videos.length, 1);
    assert.equal(last.videos[0].id, firstId);
    assert.equal(new Set([...first.videos, ...last.videos].map(item => item.id)).size, 21);
    for (const term of ["hidden GEM", "%"]) {
      const result = await (await get(path + "&q=" + encodeURIComponent(term))).json();
      assert.deepEqual(result.videos.map(item => item.id), [firstId]);
    }
    for (const url of ["/catalog?page=0", "/premium?page=-1", "/studio/videos?page=1.2"]) {
      assert.equal((await get(url, owner)).status, 400);
    }
    assert.equal((await get("/premium", viewer).then(r => r.json())).videos.length, 20);
    assert.ok((await get("/premium?page=2", viewer).then(r => r.json())).videos.length > 0);
  });

  await t.test("unfiltered totals and rows agree with and without categories", async () => {
    const full = await (await get("/catalog", viewer)).json();
    const compact = await (await get("/catalog?categories=false", viewer)).json();
    assert.ok(full.total >= 21);
    assert.equal(full.total, compact.total);
    assert.deepEqual(full.videos, compact.videos);
  });

  await t.test("totals include previews outside the current creator page", async () => {
    await db.previewPlay.create({ data: { videoId: firstId, playId: randomUUID(), watchedMs: 7500 } });
    const dashboard = await (await get("/studio/videos", owner)).json();
    assert.equal(dashboard.videos.length, 20);
    assert.equal(dashboard.total, 44);
    assert.equal(dashboard.views, 1);
    assert.equal(dashboard.watchedMs, 7500);
    const last = await (await get("/studio/videos?page=3", owner)).json();
    assert.equal(last.videos.find(v => v.id === firstId).watchedMs, 7500);
  });

  await t.test("saves are account-specific, idempotent and respect unpublishing", async () => {
    const saved = "/catalog?saved=true";
    assert.equal((await get(saved)).status, 401);
    assert.equal((await save(null, firstId, true)).status, 401);
    for (const i of [21, 22, 43]) assert.equal((await save(viewer, videos[i].id, true)).status, 404);
    for (let i = 0; i < 2; i++) assert.equal((await save(viewer, firstId, true)).status, 204);
    const mine = await (await get(saved, viewer)).json();
    assert.equal(mine.savedCount, 1);
    const filtered = await (await get(saved + "&q=missing&categories=false", viewer)).json();
    assert.equal(filtered.total, 0);
    assert.equal(filtered.savedCount, 1);
    assert.equal(mine.videos[0].saved, true);
    assert.equal((await (await get(saved, owner)).json()).total, 0);
    assert.equal((await (await get(path + "&page=2")).json()).videos[0].saved, false);
    await db.video.update({ where: { id: firstId }, data: { approved: false } });
    assert.equal((await (await get(saved, viewer)).json()).savedCount, 0);
    assert.equal((await save(viewer, firstId, false)).status, 204);
    assert.equal(await db.savedVideo.count({ where: { userId: viewer.id } }), 0);
  });
});
