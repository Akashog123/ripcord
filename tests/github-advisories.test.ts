import { expect, it, vi } from 'vitest';
import { GitHub, type GitHubOptions } from '../src/github/github.js';
import type { ProcessResult } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { advisory } from './fixtures/advisories.js';

function output(stdout: string, fields: Partial<ProcessResult> = {}): ProcessResult {
  return { stdout, stderr: '', exitCode: 0, signal: null, timedOut: false, aborted: false,
    truncated: false, lingering: false, durationMs: 1, ...fields };
}
const options = { fork: 'example/fork', redact: createRedactor([]), command: process.execPath,
  sleep: () => Promise.resolve(), random: () => 0, retryMs: 2000 };

it('reads both paginated pages as compact lines from the upstream and omits withdrawn advisories', async () => {
  const first = advisory();
  const second = advisory(2);
  const withdrawn = advisory(3, { withdrawn_at: first.published_at });
  const runner = vi.fn<NonNullable<GitHubOptions['runner']>>(() => Promise.resolve(output(
    `${JSON.stringify(first)}\n${JSON.stringify(withdrawn)}\n${JSON.stringify(second)}\n`)));
  expect(await new GitHub({ ...options, runner }).securityAdvisories('fastify/fastify')).toEqual([first, second]);
  const args = runner.mock.calls[0]?.[0].args ?? [];
  expect(args.slice(0, 5)).toEqual(['api', 'repos/fastify/fastify/security-advisories?state=published&per_page=100', '--paginate', '--jq',
    '.[] | {ghsa_id, cve_id, summary, description: ((.description // "")[0:6000]), published_at, withdrawn_at} | @json']);
  expect(args).not.toContain('--repo');
});

it('accepts 6000 Unicode code points even when they occupy 12000 UTF-16 units', async () => {
  const entry = advisory(1, { description: '😀'.repeat(6000) });
  const runner = () => Promise.resolve(output(JSON.stringify(entry)));
  expect(await new GitHub({ ...options, runner }).securityAdvisories('fastify/fastify')).toEqual([entry]);
});

it('returns an empty list only for a successful empty response', async () => {
  const runner = () => Promise.resolve(output(''));
  expect(await new GitHub({ ...options, runner }).securityAdvisories('fastify/fastify')).toEqual([]);
});

it('keeps a temporary failure unavailable after retries', async () => {
  const runner = vi.fn(() => Promise.resolve(output('', { exitCode: 1, stderr: 'HTTP 503: unavailable' })));
  await expect(new GitHub({ ...options, runner }).securityAdvisories('fastify/fastify')).rejects.toMatchObject({ name: 'Unavailable' });
  expect(runner.mock.calls.length).toBeGreaterThan(1);
});

it.each([
  output('', { exitCode: 1, stderr: 'HTTP 403: Resource not accessible' }),
  output('{'), output('{}'), output(JSON.stringify(advisory(1, { published_at: 'yesterday' }))),
])('does not turn an unreadable or invalid list into an empty list', async result => {
  const runner = () => Promise.resolve(result);
  await expect(new GitHub({ ...options, runner }).securityAdvisories('fastify/fastify'))
    .rejects.toThrow('The security advisories of fastify/fastify could not be read');
});
