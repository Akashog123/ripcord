import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

void test('crash', async () => {
  const events = process.env.RIPCORD_EVENTS;
  if (!events) throw new Error('RIPCORD_EVENTS is required');
  // Exit only after the reporter has persisted the test identity under examination.
  while (!existsSync(events) || !readFileSync(events, 'utf8').split('\n').some(line =>
    line.includes('"type":"test:dequeue"') && line.includes('"name":"crash"'))) {
    await new Promise(resolve => { setTimeout(resolve, 10); });
  }
  process.exit(17);
});
