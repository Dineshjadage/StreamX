import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { createApp } from "../dist/app.js";
import { writePolicy } from "../dist/httpPolicy.js";

async function listen(t, app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => server.close(resolve)));
  return "http://127.0.0.1:" + server.address().port;
}

test("browser response policy protects pages while allowing first-party camera and microphone", async t => {
  const url = await listen(t, createApp(async () => {}));
  const { headers } = await fetch(url + "/health");
  assert.equal(headers.get("x-content-type-options"), "nosniff");
  assert.equal(headers.get("referrer-policy"), "same-origin");
  assert.equal(headers.get("cross-origin-resource-policy"), "same-origin");
  assert.match(headers.get("content-security-policy"), /frame-ancestors 'none'/);
  assert.match(headers.get("permissions-policy"), /camera=\(self\), microphone=\(self\)/);
});

test("browser write policy covers JSON, video uploads and broadcast chunks", async t => {
  const app = createApp(async () => {}, {});
  const url = await listen(t, app);
  const send = (path, type, origin) => fetch(url + "/auth/" + path, {
    method: "POST", headers: { Origin: origin, "Content-Type": type }, body: "{}"
  });
  for (const [path, type] of [
    ["logout", "application/json"], ["studio/videos", "video/mp4"], ["live/example/chunks/0", "video/webm"]
  ]) {
    const denied = await send(path, type, "https://other.example");
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("cache-control"), "no-store");
  }
  assert.equal((await send("logout", "application/json", "null")).status, 403);
});

test("same-origin requests and native clients still work with a configured HTTPS origin", async t => {
  const app = express();
  app.use(writePolicy("https://stream.example/"));
  app.post("/change", (_req, res) => res.sendStatus(204));
  const url = await listen(t, app);
  const status = async headers => (await fetch(url + "/change", { method: "POST", headers })).status;
  assert.equal(await status({ Origin: "https://stream.example" }), 204);
  assert.equal(await status({}), 204);
  assert.equal(await status({ Origin: url }), 403);
  assert.equal(await status({ Origin: "https://stream.example:8443" }), 403);
  assert.equal(await status({ "Sec-Fetch-Site": "cross-site" }), 403);
  assert.throws(() => writePolicy("https://stream.example/path"));
});
