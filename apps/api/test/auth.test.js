import assert from "node:assert/strict";
import { randomUUID, createHash } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../dist/app.js";

const url = process.env.TEST_DATABASE_URL;
test("authentication against PostgreSQL", { skip: !url && "Set TEST_DATABASE_URL to a migrated test database" }, async t => {
  const db = new PrismaClient({ datasourceUrl: url });
  const server = createApp(async () => {}, db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}/auth`;
  const email = `auth-${randomUUID()}@example.test`;
  const credentials = { email, password: "correct horse stream test" };
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    try { await db.user.deleteMany({ where: { email } }); } finally { await db.$disconnect(); }
  });
  const post = (path, body, cookie = "") => fetch(base + path, {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body)
  });
  const me = cookie => fetch(base + "/me", { headers: { Cookie: cookie } });
  let cookie, firstCookie, user;

  await t.test("rejects weak passwords and form-encoded submissions", async () => {
    assert.equal((await post("/register", { ...credentials, displayName: "Sam\0" })).status, 400);
    assert.equal((await post("/register", { ...credentials, email: "sam\0@example.test", displayName: "Sam" })).status, 400);
    assert.equal((await post("/register", { ...credentials, password: "short", displayName: "Sam" })).status, 400);
    assert.equal((await fetch(base + "/login", { method: "POST", body: new URLSearchParams(credentials) })).status, 415);
  });
  await t.test("registers a normalized address and rejects duplicates", async () => {
    const result = await post("/register", { ...credentials, email: email.toUpperCase(), displayName: " Sam ", role: "ADMIN" });
    assert.equal(result.status, 201);
    ({ user } = await result.json());
    assert.deepEqual(user, { id: user.id, email, displayName: "Sam", role: "VIEWER" });
    const row = await db.user.findUniqueOrThrow({ where: { email } });
    assert.match(row.passwordHash, /^scrypt-v1\$/);
    assert.equal((await post("/register", { ...credentials, displayName: "Sam" })).status, 409);
  });
  await t.test("rejects unknown accounts and incorrect passwords with the same response", async () => {
    const wrong = await post("/login", { ...credentials, password: "incorrect" });
    const unknown = await post("/login", { ...credentials, email: "missing-" + email });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.deepEqual(await wrong.json(), await unknown.json());
    assert.equal(wrong.headers.get("set-cookie"), null);
  });
  async function login(previous = "") {
    const response = await post("/login", credentials, previous);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).user, user);
    const header = response.headers.get("set-cookie");
    assert.match(header, /HttpOnly/i);
    assert.match(header, /SameSite=Lax/i);
    if (process.env.NODE_ENV === "production") assert.match(header, /; Secure/i);
    return header.split(";")[0];
  }
  await t.test("issues and rotates sessions and returns the signed-in user", async () => {
    assert.equal((await me("")).status, 401);
    firstCookie = await login();
    cookie = await login(firstCookie);
    assert.notEqual(cookie, firstCookie);
    assert.equal((await me(firstCookie)).status, 401);
    const result = await me(cookie);
    assert.equal(result.status, 200);
    assert.deepEqual((await result.json()).user, user);
    const row = await db.session.findFirstOrThrow({ where: { userId: user.id } });
    assert.equal(row.tokenHash, createHash("sha256").update(cookie.split("=")[1]).digest("hex"));
  });
  await t.test("enforces roles, creator ownership and immediate demotion", async () => {
    const studio = (session) => fetch(base + "/studio/videos", { headers: { Cookie: session } });
    const target = await db.user.create({ data: { email: "other-" + email, displayName: "Other", passwordHash: "unused" } });
    try {
      await db.video.create({ data: { title: "Other upload", creatorId: target.id } });
      await db.video.create({ data: { title: "My upload", creatorId: user.id } });
      const change = role => post("/admin/users/" + target.id + "/role", { role }, cookie);
      assert.equal((await studio("")).status, 401);
      assert.equal((await studio(cookie)).status, 403);
      assert.equal((await change("UPLOADER")).status, 403);
      const setRole = role => db.user.update({ where: { id: user.id }, data: { role } });
      await setRole("UPLOADER");
      assert.deepEqual((await (await studio(cookie)).json()).videos.map(v => v.title), ["My upload"]);
      assert.equal((await change("VIEWER")).status, 403);
      await setRole("ADMIN");
      assert.equal((await change("ADMIN")).status, 400);
      assert.equal((await change("UPLOADER")).status, 204);
      assert.equal((await db.user.findUniqueOrThrow({ where: { id: target.id } })).role, "UPLOADER");
      await setRole("VIEWER");
      assert.equal((await studio(cookie)).status, 403);
    } finally {
      await db.adminEvent.deleteMany({ where: { actorId: user.id } });
      await db.video.deleteMany({ where: { creatorId: { in: [target.id, user.id] } } });
      await db.user.delete({ where: { id: target.id } });
    }
  });
  await t.test("rejects expired sessions and revokes logged-out sessions", async () => {
    await db.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(0) } });
    assert.equal((await me(cookie)).status, 401);
    cookie = await login();
    const logout = await post("/logout", {}, cookie);
    assert.equal(logout.status, 204);
    assert.equal((await me(cookie)).status, 401);
    assert.equal((await post("/logout", {}, cookie)).status, 204);
  });
  await t.test("limits repeated sign-in attempts", async () => {
    let status;
    for (let i = 0; i <= 30 && status !== 429; i++) status = (await post("/login", {})).status;
    assert.equal(status, 429);
  });
});
