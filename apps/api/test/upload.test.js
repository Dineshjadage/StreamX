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
});
