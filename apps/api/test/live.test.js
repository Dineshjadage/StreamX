import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../dist/app.js";

test("live broadcasting", { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const db = new PrismaClient({ datasourceUrl: process.env.TEST_DATABASE_URL });
  const app = createApp(async () => {}, db);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port + "/auth";
  const ids = [];
  t.after(async () => {
    app.locals.shutdownLive();
    await new Promise(resolve => server.close(resolve));
    await db.adminEvent.deleteMany({ where: { actorId: { in: ids } } });
    await db.user.deleteMany({ where: { id: { in: ids } } });
    await db.$disconnect();
  });

  async function account(role) {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = createHash("sha256").update(token).digest("hex");
    const { id } = await db.user.create({ data: {
      email: randomUUID() + "@example.test", displayName: role, passwordHash: "unused", role,
      sessions: { create: { tokenHash, expiresAt: new Date(Date.now() + 120000) } }
    } });
    ids.push(id);
    return { id, cookie: (process.env.NODE_ENV === "production" ? "__Host-" : "") + "streamx_session=" + token };
  }
  const owner = await account("UPLOADER");
  const other = await account("UPLOADER");
  const admin = await account("ADMIN");
  const viewer = await account("VIEWER");
  function post(path, user, data = {}) {
    return fetch(base + path, {
      method: "POST", headers: {
        Cookie: user?.cookie ?? "", "Content-Type": Buffer.isBuffer(data) ? "video/webm" : "application/json"
      },
      body: Buffer.isBuffer(data) ? data : JSON.stringify(data)
    });
  }
  const start = (user, title = "Morning show") => post("/live", user, { title });
  const list = async () => (await (await fetch(base + "/live")).json()).streams;
  const stop = (id, user) => post("/live/" + id + "/stop", user);

  await t.test("requires a creator and keeps a new broadcast private until encoded", async () => {
    assert.equal((await start(null)).status, 401);
    assert.equal((await start(viewer)).status, 403);
    assert.equal((await start(owner, "  ")).status, 400);
    const response = await start(owner);
    assert.equal(response.status, 201);
    const { id } = await response.json();
    assert.deepEqual(await list(), []);
    assert.equal((await start(owner)).status, 409);
    assert.equal((await stop(id, other)).status, 404);
    assert.equal((await stop(id, viewer)).status, 403);
    const path = "/live/" + id + "/chunks/";
    assert.equal((await post(path + 0, other, Buffer.from("a"))).status, 404);
    assert.equal((await post(path + 0, admin, Buffer.from("a"))).status, 404);
    assert.equal((await post(path + 0, owner)).status, 415);
    assert.equal((await post(path + 1, owner, Buffer.from("a"))).status, 409);
    assert.equal((await post(path + 0, owner, Buffer.alloc(2097153))).status, 413);
    assert.equal((await stop(id, owner)).status, 204);
    assert.equal((await post(path + 0, owner, Buffer.from("a"))).status, 404);
  });

  await t.test("encodes real WebM into public HLS and blocks media after moderation", async () => {
    const media = execFileSync("ffmpeg", [
      "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=128x96:r=12",
      "-t", "9", "-c:v", "libvpx", "-threads", "1", "-deadline", "realtime", "-f", "webm", "pipe:1"
    ]);
    const { id } = await (await start(owner)).json();
    const path = "/live/" + id;
    const hls = base + path + "/hls/";
    const chunk = (n, bytes) => post(path + "/chunks/" + n, owner, bytes);
    assert.equal((await chunk(0, media.subarray(0, 4096))).status, 200);
    assert.equal((await chunk(0, media.subarray(0, 4096))).status, 409);
    assert.equal((await chunk(1, media.subarray(4096))).status, 200);
    for (let i = 0; i < 100 && !(await list()).length; i++) await sleep(100);
    assert.deepEqual(await list(), [{ id, title: "Morning show", creator: "UPLOADER" }]);
    const playlist = await fetch(hls + "index.m3u8");
    assert.equal(playlist.status, 200);
    assert.equal(playlist.headers.get("cache-control"), "no-store");
    const manifest = await playlist.text();
    assert.match(manifest, /^#EXTM3U/);
    assert.doesNotMatch(manifest, /#EXT-X-ENDLIST/);
    const [part] = manifest.match(/part-\d+\.ts/);
    const segment = await fetch(hls + part);
    assert.equal(segment.status, 200);
    assert.ok((await segment.arrayBuffer()).byteLength > 0);
    assert.equal((await fetch(hls + "index.m3u8.tmp")).status, 404);
    assert.equal((await stop(id, admin)).status, 204);
    assert.deepEqual(await list(), []);
    for (const asset of [part, "index.m3u8"]) assert.equal((await fetch(hls + asset)).status, 404);
    assert.equal(await db.adminEvent.count({ where: { actorId: admin.id, action: "STOP_LIVE", targetId: id } }), 1);
  });

  await t.test("revoking uploads and logging out both release the stream slot", async () => {
    const { id } = await (await start(owner)).json();
    assert.equal((await post("/admin/users/" + owner.id + "/role", admin, { role: "VIEWER" })).status, 204);
    assert.equal((await stop(id, admin)).status, 404);
    assert.equal((await start(owner)).status, 403);
    const session = await (await start(other)).json();
    assert.equal((await post("/logout", other)).status, 204);
    assert.equal((await stop(session.id, admin)).status, 404);
  });
});
