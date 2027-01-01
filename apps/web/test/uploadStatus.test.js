import test from 'node:test';
import assert from 'node:assert/strict';
import { uploadStatus } from '../src/lib/uploadStatus.js';

test('only ready media can display a moderation decision', () => {
  const status = (state, revision = 0, approved = false) => uploadStatus({ source: { state }, revision, approved });
  assert.equal(status('QUEUED'), 'Queued for processing');
  assert.equal(status('PROCESSING'), 'Processing');
  assert.match(status('FAILED'), /^Processing failed/);
  assert.equal(uploadStatus({ source: null }), 'Source unavailable');
  assert.equal(status('READY'), 'Awaiting approval');
  assert.equal(status('READY', 1), 'Withheld');
  assert.equal(status('READY', 2, true), 'Approved');
});
