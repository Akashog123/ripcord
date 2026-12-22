import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

void test('before', () => {});
void test('exit in the middle', async () => {
  const events = process.env.RIPCORD_EVENTS;
  if (!events) throw new Error('RIPCORD_EVENTS is required');
  while (!existsSync(events) || !readFileSync(events, 'utf8').split('\n').some(line =>
    line.includes('"type":"test:dequeue"') && line.includes('"name":"exit in the middle"'))) {
    await new Promise(resolve => { setTimeout(resolve, 10); });
  }
  process.exit(17);
});
void test('after', () => { throw new Error('should not run'); });
