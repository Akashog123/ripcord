import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { readFixture } from '../src/drill/fixture.js';
import { acquireInstanceLock } from '../src/durable/instance-lock.js';
import { runCli } from '../src/cli/commands.js';
import { terminal } from './fixtures/cli-world.js';
import { active, assertComplete, drill } from './fixtures/drill-world.js';
import { withDirectory } from './fixtures/repo.js';

it('runs the real pipeline offline with ten expected outcomes and both reports', async () => {
  await withDirectory(async cwd => {
    using live = acquireInstanceLock(join(cwd, '.ripcord', 'instance.lock'));
    live.assertHeld();
    const result = await drill(cwd);
    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
    expect(result.stdout.split('\n')[0]).toBe('DRILL. Press Ctrl+C or kill this process at any time, then run the same command again.');
    expect(result.stdout).toMatch(process.platform === 'win32' ? /taskkill \/PID \d+ \/T \/F/u : /kill -9 \d+/u);
    expect(result.stderr).toBe('');
    await assertComplete(cwd, result.stdout);
  });
}, 900_000);

it('finishes a mismatched drill with exit 1 and starts a new one next time', async () => {
  await withDirectory(async cwd => {
    await drill(cwd, ['--kill-at', '1']);
    const root = await active(cwd);
    const fixture = await readFixture(root);
    const first = fixture.recordings[0];
    if (!first) throw new Error('Missing recording');
    first.outcome = 'gave_up';
    await writeFile(join(root, 'fixture.json'), JSON.stringify(fixture));
    const result = await drill(cwd);
    expect(result.exitCode, result.stdout + result.stderr).toBe(1);
    for (const file of ['MORNING_REPORT.md', 'morning-report.html']) {
      const report = await readFile(join(root, file), 'utf8');
      expect(report).toContain('in the middle of fetching the base');
      expect(report).toContain('0 finished steps kept, 1 started again');
      expect(report).not.toContain('change not known');
    }
    expect(result.stdout).toContain('9 of 10 outcomes as expected');
    expect(await readFile(join(root, '.finished'), 'utf8')).toBe('DRILL complete\n');
    await drill(cwd, ['--kill-at', '1']);
    expect(await active(cwd)).not.toBe(root);
  });
}, 900_000);

it('starts a different marked drill with --fresh and retains the interrupted one', async () => {
  await withDirectory(async cwd => {
    expect((await drill(cwd, ['--kill-at', '1'])).exitCode).not.toBe(0);
    const first = await active(cwd);
    expect((await drill(cwd, ['--fresh', '--kill-at', '1'])).exitCode).not.toBe(0);
    expect(await active(cwd)).not.toBe(first);
    expect(await readFile(join(first, '.ripcord-drill'), 'utf8')).toBe('DRILL created by Ripcord\n');
  });
}, 180_000);

it('refuses simultaneous drills with a plain sentence and does not take the live lock', async () => {
  await withDirectory(async cwd => {
    const base = join(cwd, '.ripcord', 'drill');
    await mkdir(base, { recursive: true });
    using live = acquireInstanceLock(join(cwd, '.ripcord', 'instance.lock'));
    using held = acquireInstanceLock(join(base, 'instance.lock'));
    live.assertHeld(); held.assertHeld();
    const result = await drill(cwd);
    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain('DRILL is already running. Stop that drill before starting another.');
    expect(result.stdout).not.toMatch(/\n {1,12}at /u);
    expect(result.stderr).toBe('');
  });
}, 90_000);

it.each(['0', '-0', '-1', '-1.5', '-1e3', '1.5', 'word', '9007199254740992'])('rejects an invalid --kill-at %s before creating a drill', async value => {
  await withDirectory(async cwd => {
    const io = terminal();
    expect(await runCli(['drill', '--kill-at', value], { cwd, env: {}, terminal: io.output })).toBe(2);
    expect(io.lines).toEqual(['DRILL --kill-at needs a positive whole step number.']);
  });
});
