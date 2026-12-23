import { readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { runProcess, type ProcessResult } from '../src/process/run-process.js';
import { environment } from '../src/tirion/runner.js';
import { probeResult, tirionProbe } from '../src/cli/tirion-probe.js';
import { withDirectory } from './fixtures/repo.js';
const answer = (status: string, detail = '') => JSON.stringify({ schema: 1, command: 'doctor', data: {
  checks: [{ name: 'probe:fixture', status, detail }] } });
const result = (stdout: string, exitCode = 0): ProcessResult => ({ stdout, stderr: '', exitCode, signal: null,
  timedOut: false, aborted: false, truncated: false, lingering: false, durationMs: 1 });
it.each([
  ['ok', '', 'ok'], ['fail', '401 Unauthorized', 'problem'], ['fail', '403 Forbidden', 'problem'],
  ['warn', 'skipping probe: KEY is not set', 'problem'], ['fail', 'HTTP 503', 'note'],
] as const)('reads a %s probe with %s from the checks', (status, detail, level) => {
  expect(probeResult(answer(status, detail)).level).toBe(level);
  if (level === 'problem') expect(probeResult(answer(status, detail)).message).toBe('Tirion is not signed in. Run tirion auth login, or name the variable of its key in TIRION_ENV_PASS.');
});
it.each(['not json', '{}', '{"data":{"checks":[]}}', '{"data":{"checks":[{"name":"version","status":"ok"}]}}'])('does not guess a sign-in from %s', text => {
  expect(probeResult(text)).toEqual({ level: 'note', message: 'Tirion sign-in was not checked' });
});
it.each([0, 1])('reads stdout on exit %i with the runner environment, empty state folder and 60 second limit', async exitCode => {
  await withDirectory(async cwd => {
    const source = { ...process.env, TIRION_BIN: process.execPath, TIRION_ENV_PASS: ['FIXTURE_KEY', 'GH_TOKEN', 'ALIAS'].join(','),
      FIXTURE_KEY: 'fixture-key', GH_TOKEN: 'github-secret', ALIAS: 'github-secret', SONAR_TOKEN: 'sonar-secret' };
    const runner = vi.fn<typeof runProcess>(async options => {
      expect(options.env).toEqual(environment(source));
      expect(options.env.FIXTURE_KEY).toBe('fixture-key');
      expect(options.env.GH_TOKEN).toBeUndefined();
      expect(options.env.ALIAS).toBeUndefined();
      expect(options.args).toEqual(['doctor', '--probe', '--json']);
      expect(options.timeoutMs).toBe(60_000);
      expect(dirname(options.cwd)).toBe(join(cwd, '.ripcord'));
      expect(await readdir(options.cwd)).toEqual([]);
      return result(answer('fail', '401 Unauthorized'), exitCode);
    });
    expect((await tirionProbe(cwd, source, loadConfig(source, cwd), runner)).level).toBe('problem');
    expect(await readdir(join(cwd, '.ripcord'))).toEqual([]);
  });
});
it('removes the empty probe directory even after the runner throws', async () => {
  await withDirectory(async cwd => {
    const source = { TIRION_BIN: process.execPath };
    const runner = vi.fn<typeof runProcess>(() => Promise.reject(new Error('fixture failure')));
    await expect(tirionProbe(cwd, source, loadConfig(source, cwd), runner)).rejects.toThrow('fixture failure');
    expect(await readdir(join(cwd, '.ripcord'))).toEqual([]);
  });
});
