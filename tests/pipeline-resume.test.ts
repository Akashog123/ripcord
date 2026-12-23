import { readFile, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { baseEnv, runProcess } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { temporary } from './helpers.js';

async function child(root: string, killAt = 0) {
  return runProcess({ command: process.execPath,
    args: ['--import', pathToFileURL(resolve('tests/fixtures/night-loader.ts')).href, resolve('tests/fixtures/night-child.ts'), root, String(killAt)],
    cwd: process.cwd(), env: baseEnv(process.env), redact: createRedactor([]), timeoutMs: 90000 });
}
it('restarts a SIGKILL night at ten saved boundaries without repeating saved work or changing the queue order', async () => {
  const baseline = await temporary();
  const completed = await child(baseline);
  expect(completed.stderr, completed.stdout).not.toContain('Error:');
  expect(completed.exitCode).toBe(0);
  const expected = await readFile(join(baseline, 'result.json'), 'utf8');
  const points = [1, 8, 15, 22, 29, 36, 43, 50, 57, 68];
  const verify = async (point: number) => {
    const root = await temporary();
    const killed = await child(root, point);
    expect(killed.exitCode).not.toBe(0);
    const resumed = await child(root);
    expect(resumed.stderr, resumed.stdout).not.toContain('Error:');
    expect(resumed.exitCode).toBe(0);
    expect(await readFile(join(root, 'result.json'), 'utf8')).toBe(expected);
    expect((await readdir(join(root, 'actions'))).sort((a, b) => a.localeCompare(b)))
      .toEqual((await readdir(join(baseline, 'actions'))).sort((a, b) => a.localeCompare(b)));
    const log = await readFile(join(root, 'shift.log'), 'utf8');
    expect(log).toContain('RESUMING INTERRUPTED SHIFT night');
    expect(log).not.toContain('step list unavailable');
  };
  for (let offset = 0; offset < points.length; offset += 5) {
    await Promise.all(points.slice(offset, offset + 5).map(verify));
  }
}, 90000);
