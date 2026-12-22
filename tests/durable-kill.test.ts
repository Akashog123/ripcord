import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { killPoints, startWorker } from './fixtures/durable-process.js';

async function summary(directory: string): Promise<unknown> {
  return JSON.parse(await readFile(join(directory, 'summary.json'), 'utf8')) as unknown;
}

describe('real process recovery', () => {
  it('preserves attempts, feedback and effects at every kill boundary', async () => {
    const root = await mkdtemp(join(tmpdir(), 'ripcord-kill-'));
    try {
      const baseline = join(root, 'baseline');
      const reference = await startWorker(baseline).result;
      expect(reference.code, reference.output).toBe(0);
      const expected = await summary(baseline);
      for (let offset = 0; offset < killPoints.length; offset += 4) {
        await Promise.all(killPoints.slice(offset, offset + 4).map(async point => {
          const directory = join(root, point.replaceAll('/', '-'));
          const killed = await startWorker(directory, point).result;
          expect(killed.checkpoint, `${point}: ${killed.output}`).toBe(true);
          const resumed = await startWorker(directory).result;
          expect(resumed.code, `${point}: ${resumed.output}`).toBe(0);
          expect(await summary(directory), point).toEqual(expected);
        }));
      }
    } finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
  }, 180_000);

  it('refuses a second process and admits a new holder after SIGKILL', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'ripcord-lock-'));
    const holder = startWorker(directory, 'lock');
    try {
      await Promise.race([holder.ready, holder.result.then(result => { throw new Error(result.output); })]);
      const rejected = await startWorker(directory, 'lock').result;
      expect(rejected.code).not.toBe(0);
      expect(rejected.output).toContain('AlreadyRunningError');
      holder.child.kill('SIGKILL');
      await holder.result;
      const successor = startWorker(directory, 'lock');
      await Promise.race([successor.ready, successor.result.then(result => { throw new Error(result.output); })]);
      successor.child.kill('SIGKILL');
      await successor.result;
    } finally {
      if (holder.child.exitCode === null) holder.child.kill('SIGKILL');
      await holder.result;
      await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
    }
  }, 60_000);
});
