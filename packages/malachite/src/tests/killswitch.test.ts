import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { sleepUnlessCancelled } from '../utils/killswitch.js';

describe('sleepUnlessCancelled', () => {
  it('sleeps the full time when nothing cancels', async () => {
    assert.equal(await sleepUnlessCancelled(10, new AbortController().signal), true);
  });

  it('wakes at once on cancel and reports it', async () => {
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => controller.abort(), 20);
    assert.equal(await sleepUnlessCancelled(60_000, controller.signal), false);
    assert.ok(Date.now() - started < 1_000);
  });
});
