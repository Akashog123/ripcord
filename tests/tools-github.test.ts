import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GitHub } from '../src/github/github.js';
import { Retryable, withRetry } from '../src/github/retry.js';
import { Unavailable } from '../src/durable/errors.js';
import { temporary } from './helpers.js';
import { createRedactor } from '../src/redact.js';
const redact = createRedactor([]);

const head = 'a'.repeat(40);
const request = { branch: 'ripcord/undo-abc', base: 'main', head, title: 'Undo change', body: 'Evidence', draft: false };
async function fixture(mode: string): Promise<{ github: GitHub; state: string }> {
  const folder = await temporary();
  const state = join(folder, 'state');
  return { state, github: new GitHub({ redact, fork: 'example/fork', command: process.execPath,
    commandArgs: [resolve('tests/fixtures/tools-gh.mjs'), mode, state], sleep: () => Promise.resolve() }) };
}

describe('GitHub fork adapter', () => {
  it.each(['existing', 'new', 'lost'])('reconciles %s pull requests', async mode => {
    const { github, state } = await fixture(mode);
    const result = await github.ensurePullRequest(request);
    expect(result.number).toBe(7);
    const log = await readFile(`${state}.log`, 'utf8');
    const commands = log.trim().split('\n');
    expect(commands.every(line => line.includes('"--repo","example/fork"'))).toBe(true);
    expect(commands.filter(line => line.includes('"create"'))).toHaveLength(mode === 'existing' ? 0 : 1);
    if (mode === 'existing') expect(log).toContain('"edit"');
    expect(log).toContain('"--body-file"');
    expect(log).not.toContain('"--body"');
  });

  it.each(['existing', 'new'])('checks for a person action only immediately before creation: %s', async mode => {
    const { github, state } = await fixture(mode);
    const beforeCreate = vi.fn(() => Promise.reject(new Error('A person closed the request')));
    if (mode === 'existing') {
      await github.ensurePullRequest({ ...request, beforeCreate });
      expect(beforeCreate).not.toHaveBeenCalled();
    } else {
      await expect(github.ensurePullRequest({ ...request, beforeCreate })).rejects.toThrow('A person closed the request');
      expect(beforeCreate).toHaveBeenCalledOnce();
    }
    expect(await readFile(`${state}.log`, 'utf8')).not.toContain('"create"');
  });

  it('does not accept a different head', async () => {
    const { github } = await fixture('mismatch');
    await expect(github.ensurePullRequest(request)).rejects.toThrow('head does not match');
  });

  it('validates the fork and branch before starting a process', async () => {
    expect(() => new GitHub({ redact, fork: 'https://github.com/upstream/repo' })).toThrow('explicit fork');
    const run = vi.fn<Parameters<GitHub['pushBranch']>[0]['hub']['git']['run']>();
    const github = new GitHub({ redact, fork: 'example/fork' });
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, commit: head, branch: 'main', expected: '' })).rejects.toThrow('ripcord/');
    expect(run).not.toHaveBeenCalled();
  });

  it('pushes one commit with an exact lease to the configured fork', async () => {
    const run = vi.fn(() => Promise.resolve(''));
    const github = new GitHub({ redact, fork: 'example/fork' });
    await github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, commit: head, branch: request.branch, expected: '' });
    const args = run.mock.calls[0];
    expect(JSON.stringify(args)).toContain('--force-with-lease=refs/heads/ripcord/undo-abc:');
    expect(JSON.stringify(args)).toContain('https://github.com/example/fork.git');
    expect(JSON.stringify(args)).toContain('credential.helper=!gh auth git-credential');
  });

  it.each([['present', `${head}\trefs/heads/${request.branch}\n`, head], ['absent', '', '']])('reads the %s fork branch head through the hub', async (_name, output, expected) => {
    const run = vi.fn((args: readonly string[]) => {
      expect(args).toContain('ls-remote');
      return Promise.resolve(output);
    });
    const hub = { git: { run, resolveCommit: () => Promise.resolve(head) } };
    const github = new GitHub({ redact, fork: 'example/fork', hub });
    expect(await github.branchHead(request.branch)).toBe(expected);
    expect(run).toHaveBeenCalledWith(['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
      '-c', 'credential.useHttpPath=true', 'ls-remote', '--heads', 'https://github.com/example/fork.git', `refs/heads/${request.branch}`], { timeoutMs: 30_000 });
  });

  it('does not push when the fork already has the desired commit', async () => {
    const run = vi.fn(() => Promise.resolve(`${head}\trefs/heads/${request.branch}\n`));
    const hub = { git: { run, resolveCommit: () => Promise.resolve(head) } };
    const github = new GitHub({ redact, fork: 'example/fork', hub });
    const expected = await github.branchHead(request.branch);
    await github.pushBranch({ hub, branch: request.branch, commit: head, expected });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('refuses to read non-ripcord branches', async () => {
    const run = vi.fn(() => Promise.resolve(''));
    const github = new GitHub({ redact, fork: 'example/fork', hub: { git: { run, resolveCommit: () => Promise.resolve(head) } } });
    await expect(github.branchHead('main')).rejects.toThrow('ripcord/');
    expect(run).not.toHaveBeenCalled();
  });

  it.each([`${head}\trefs/heads/other\n`, 'not-a-sha\trefs/heads/ripcord/undo-abc\n',
    `${head}\trefs/heads/${request.branch}\n${head}\trefs/heads/${request.branch}\n`])('rejects malformed remote branch evidence (%#)', async output => {
    const hub = { git: { run: () => Promise.resolve(output), resolveCommit: () => Promise.resolve(head) } };
    await expect(new GitHub({ redact, fork: 'example/fork', hub }).branchHead(request.branch)).rejects.toThrow();
  });

  it('lists at most 300 open pull requests and retains only ripcord branches', async () => {
    const { github, state } = await fixture('list-all');
    const result = await github.openPullRequests();
    expect(result).toHaveLength(299);
    expect(result.map(value => value.state)).toEqual(Array.from({ length: 299 }, () => 'OPEN'));
    expect(result.every(value => value.headRefName.startsWith('ripcord/'))).toBe(true);
    const log = await readFile(`${state}.log`, 'utf8');
    expect(log).toContain('"--state","open","--limit","300"');
    expect(log).toContain('"--repo","example/fork"');
  });

  it('matches the verified head on merge and returns the confirmed merge commit', async () => {
    const { github, state } = await fixture('existing');
    expect(await github.mergePullRequest({ number: 7, head, base: 'main' })).toBe('c'.repeat(40));
    const log = await readFile(`${state}.log`, 'utf8');
    expect(log).toContain('"--match-head-commit"');
    expect(log).toContain(head);
    expect(log).toContain('mergeCommit');
    expect(log.trim().split('\n').filter(line => line.includes('"merge"'))).toHaveLength(1);
  });

  it('can close the open canary', async () => {
    const { github, state } = await fixture('existing');
    await github.closePullRequest(7);
    expect(await readFile(`${state}.log`, 'utf8')).toContain('"close","7"');
  });

  it.each(['HTTP 429', 'HTTP 503', 'The requested URL returned error: 429', 'The requested URL returned error: 502'])('retries only contextual HTTP status failures (%s)', async message => {
    const run = vi.fn(() => Promise.reject(new Error(message)));
    const github = new GitHub({ redact, fork: 'example/fork', retryMs: 0 });
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, commit: head,
      branch: request.branch, expected: '' })).rejects.toBeInstanceOf(Unavailable);
    const cli = new GitHub({ redact, fork: 'example/fork', command: process.execPath, retryMs: 0,
      runner: () => Promise.resolve({ exitCode: 1, signal: null, stdout: '', stderr: message, timedOut: false,
        aborted: false, truncated: false, lingering: false, durationMs: 1 }) });
    await expect(cli.closePullRequest(7)).rejects.toBeInstanceOf(Unavailable);
  });

  it('does not retry commit ids that happen to contain HTTP status digits', async () => {
    const message = 'Rejected commit abc429def503abc';
    const run = vi.fn(() => Promise.reject(new Error(message)));
    const github = new GitHub({ redact, fork: 'example/fork', retryMs: 0 });
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, commit: head,
      branch: request.branch, expected: '' })).rejects.toThrow(message);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('uses the supplied redactor without redacting ordinary environment values', async () => {
    const supplied = createRedactor(['github-fixture-secret']);
    const github = new GitHub({ redact: supplied, fork: 'example/fork', command: process.execPath, env: { ...process.env, NORMAL: 'ordinary' },
      runner: execution => {
        expect(execution.redact).toBe(supplied);
        return Promise.resolve({ exitCode: 1, signal: null, stdout: '', stderr: 'ordinary github-fixture-secret', timedOut: false,
          aborted: false, truncated: false, lingering: false, durationMs: 1 });
      } });
    await expect(github.closePullRequest(7)).rejects.toThrow('ordinary [redacted]');
  });

  it('bounds retry waits even with a stand-in clock', async () => {
    const waits: number[] = [];
    await expect(withRetry(() => Promise.reject(new Retryable('offline')), {
      retryMs: 10, random: () => 0, sleep: ms => { waits.push(ms); return Promise.resolve(); },
    })).rejects.toBeInstanceOf(Unavailable);
    expect(waits).toHaveLength(0);
  });
});
