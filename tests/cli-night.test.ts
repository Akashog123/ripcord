import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runNight, stopRequests } from '../src/cli/night.js';
import { runCli } from '../src/cli/commands.js';
import { locations } from '../src/cli/paths.js';
import { terminal } from './fixtures/cli-world.js';
import { targetInput, withDirectory } from './fixtures/repo.js';

it('names the drill first in the help and keeps the inner night command out of it', async () => {
  const io = terminal();
  expect(await runCli(['--help'], { terminal: io.output })).toBe(0);
  const help = io.lines.join('\n');
  expect(io.lines[2]).toMatch(/^ {2}drill \[--fresh\]/u);
  expect(help).toContain('start:');
  expect(help).not.toMatch(/^ *night\b/mu);
});
it('handles duplicate signals and stop messages as one request and removes every listener', () => {
  const controller = new AbortController();
  let count = 0;
  controller.signal.addEventListener('abort', () => { count++; });
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'] as const;
  const before = signals.map(signal => process.listenerCount(signal));
  const messages = process.listenerCount('message');
  const release = stopRequests(controller);
  try {
    process.emit('message', { type: 'unrelated' }, undefined);
    expect(controller.signal.aborted).toBe(false);
    process.emit('message', { type: 'stop' }, undefined);
    for (const signal of signals) process.emit(signal);
    process.emit('message', { type: 'stop' }, undefined);
    expect(controller.signal.aborted).toBe(true);
    expect(count).toBe(1);
  } finally { release(); }
  expect(signals.map(signal => process.listenerCount(signal))).toEqual(before);
  expect(process.listenerCount('message')).toBe(messages);
});
it('reports bad configuration and missing targets as clean actionable failures before opening state', async () => {
  await withDirectory(async cwd => {
    for (const env of [{ SHIFT_DURATION_HOURS: 'invalid' }, {}]) {
      const io = terminal();
      expect(await runNight({ paths: locations(cwd, env), env, terminal: io.output })).toBe(2);
      expect(io.lines).toHaveLength(1);
      expect(io.lines[0]).toContain('run npx ripcord start again');
      expect(existsSync(join(cwd, '.ripcord', 'state.db'))).toBe(false);
    }
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const env = { TIRION_BIN: join(cwd, 'missing-tirion') }, io = terminal();
    expect(await runNight({ paths: locations(cwd, env), env, terminal: io.output })).toBe(2);
    expect(io.lines[0]).toContain('Tirion was not found');
    expect(existsSync(join(cwd, '.ripcord', 'state.db'))).toBe(false);
  });
});
