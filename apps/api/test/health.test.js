import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../dist/app.js";

for (const [path, dbAvailable, expectedCode, status] of [
  ["/health", false, 200, "ok"],
  ["/ready", true, 200, "ready"],
  ["/ready", false, 503, "unavailable"]
]) {
  test(`${path} returns ${expectedCode} with database availability ${dbAvailable}`, async (t) => {
    let probes = 0;
    const app = createApp(async () => {
      probes++;
      if (!dbAvailable) throw new Error("Database unavailable");
    });
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise((resolve) => server.close(resolve)));
    await once(server, "listening");
    const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    assert.equal(response.status, expectedCode);
    assert.deepEqual(await response.json(), { status });
    assert.equal(probes, path === "/ready" ? 1 : 0);
  });
}
