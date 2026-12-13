import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { idleTimer } from '../src/llm/idle';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('idleTimer', () => {
  it('fires only after the interval passes without a touch', async () => {
    let fired = 0;
    const idle = idleTimer(100, () => fired++);
    idle.touch();
    await sleep(60);
    idle.touch();
    await sleep(60);
    assert.equal(fired, 0, 'touch resets the countdown');
    await sleep(80);
    assert.equal(fired, 1);
    assert.equal(idle.fired, true);
    idle.stop();
  });

  it('does not re-arm after stop, so a late touch cannot leak a timer', async () => {
    let fired = 0;
    const idle = idleTimer(50, () => fired++);
    idle.touch();
    idle.stop();
    idle.touch();
    await sleep(80);
    assert.equal(fired, 0);
    assert.equal(idle.fired, false);
  });
});
