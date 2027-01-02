import assert from 'node:assert/strict';
import test from 'node:test';
import { pollVisible } from '../src/lib/poll.js';

test('hidden tabs pause refreshes and visible tabs resume without overlapping requests', async () => {
  const source = new EventTarget();
  const visibility = hidden => {
    source.hidden = hidden;
    source.dispatchEvent(new Event('visibilitychange'));
  };
  source.hidden = true;
  let calls = 0;
  let finish;
  const stop = pollVisible(() => {
    calls++;
    return new Promise(resolve => { finish = resolve; });
  }, 60000, source);
  try {
    assert.equal(calls, 0);
    visibility(false);
    assert.equal(calls, 1);
    visibility(true);
    visibility(false);
    assert.equal(calls, 1);
    finish();
    await Promise.resolve();
    visibility(true);
    assert.equal(calls, 1);
    visibility(false);
    assert.equal(calls, 2);
  } finally { stop(); }
  finish();
  await Promise.resolve();
  visibility(false);
  assert.equal(calls, 2);
});
