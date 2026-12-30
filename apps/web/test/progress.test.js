import assert from 'node:assert/strict';
import test from 'node:test';
import { sendProgress } from '../src/lib/progress.js';

test('retries temporary failures with the same play ID and cumulative time', async () => {
  const bodies = [];
  const result = await sendProgress('video', 'play', 2000, async (_, request) => {
    bodies.push(request.body);
    if (bodies.length === 1) throw new Error('offline');
    return new Response(null, { status: bodies.length === 2 ? 503 : 204 });
  });
  assert.equal(result, true);
  assert.equal(bodies.length, 3);
  assert.equal(new Set(bodies).size, 1);
});

test('reports denied progress without repeated submissions', async () => {
  let requests = 0;
  const result = await sendProgress('video', 'play', 2000, async () => {
    requests++;
    return new Response(null, { status: 403 });
  });
  assert.equal(result, false);
  assert.equal(requests, 1);
});
