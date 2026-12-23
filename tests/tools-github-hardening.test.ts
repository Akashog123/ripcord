import { readFile } from 'node:fs/promises';
import { isAbsolute, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GitHub, transient, type GitHubOptions } from '../src/github/github.js';
import { GitError } from '../src/git/git.js';
import { Unavailable } from '../src/durable/errors.js';
import type { ProcessResult } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { temporary } from './helpers.js';

const head = 'a'.repeat(40);
const mergeCommit = 'c'.repeat(40);
const redact = createRedactor([]);
const request = { branch: 'ripcord/undo-abc', base: 'main', head, title: 'Undo', body: 'Evidence', draft: false };
const pr = { number: 7, state: 'OPEN', headRefName: request.branch, headRefOid: head, baseRefName: 'main',
  isDraft: false, isCrossRepository: false, url: 'https://github.com/example/fork/pull/7' };
function output(data: unknown, fields: Partial<ProcessResult> = {}): ProcessResult {
  return { exitCode: 0, signal: null, stdout: JSON.stringify(data), stderr: '', timedOut: false,
    aborted: false, truncated: false, lingering: false, durationMs: 1, ...fields };
}

it.each(['a pull request already exists: https://github.com/a/b/pull/512', 'pull request 503 is closed', 'https://github.com/a/500'])('does not retry a refusal containing a number: %s', async message => {
  expect(transient(message)).toBe(false);
  const runner = vi.fn(() => Promise.resolve(output(null, { exitCode: 1, stderr: message })));
  const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner });
  await expect(github.pullRequest(512)).rejects.toThrow('GitHub command failed');
  expect(runner).toHaveBeenCalledOnce();
});
it.each(['HTTP 500', 'HTTP 503', 'status 502', 'status: 504', 'answered 500', 'returned 503',
  'The requested URL returned error: 502', 'SonarQube request failed with HTTP 503', 'HTTP 429',
  'HTTP 403: API rate limit exceeded', 'unexpected EOF', 'connection timeout'])('keeps a real outage temporary: %s', message => {
  expect(transient(message)).toBe(true);
});

describe('GitHub publication boundaries', () => {
  it('reads every request state in one call, newest first and only on our fork branch', async () => {
    const closedAt = '2026-12-22T22:00:00Z';
    const older = { ...pr, state: 'CLOSED', closedAt, comments: [{ body: 'Ripcord closed this: Not checked.', createdAt: closedAt }] };
    const newest = { ...pr, number: 9, state: 'MERGED', closedAt, comments: [] };
    const runner = vi.fn<NonNullable<GitHubOptions['runner']>>(() => Promise.resolve(output([
      older, { ...newest, number: 11, isCrossRepository: true }, { ...newest, number: 10, headRefName: 'ripcord/other' }, newest,
    ])));
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner });
    expect(await github.pullRequests(request.branch)).toEqual([newest, older]);
    expect(runner).toHaveBeenCalledOnce();
    expect(runner.mock.calls[0]?.[0].args).toEqual(['pr', 'list', '--state', 'all', '--head', request.branch,
      '--limit', '300', '--json', 'number,state,headRefOid,headRefName,url,isDraft,baseRefName,isCrossRepository,body,mergeCommit,closedAt,comments', '--repo', 'example/fork']);
  });

  it.each(['list', 'find', 'view', 'mergeCommit'] as const)('treats incomplete %s answers as unavailable and accepts the next answer', async operation => {
    for (const stdout of ['{', 'null', '{}', JSON.stringify({ ...pr, number: 0, url: '' }),
      JSON.stringify({ ...pr, isDraft: undefined }), JSON.stringify({ ...pr, state: undefined })]) {
      let incomplete = true;
      const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
        if (incomplete) return Promise.resolve(output(null, { stdout: execution.args.includes('list') && stdout.startsWith('{') && stdout !== '{' ? `[${stdout}]` : stdout }));
        return Promise.resolve(output(execution.args.includes('list') ? [pr] : { ...pr, mergeCommit: null }));
      } });
      const read = () => {
        if (operation === 'list') return github.openPullRequests();
        if (operation === 'find') return github.ensurePullRequest(request);
        if (operation === 'view') return github.pullRequest(7);
        return github.mergeCommit(7);
      };
      await expect(read()).rejects.toMatchObject({ name: 'Unavailable', message: 'GitHub returned an incomplete pull request' });
      incomplete = false;
      await expect(read()).resolves.toBeDefined();
    }
  });

  it.each([{ ...pr, isCrossRepository: true }, { ...pr, headRefName: 'other' }])('keeps foreign requests as ordinary errors (%j)', async value => {
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      runner: execution => Promise.resolve(output(execution.args.includes('list') ? [value] : value)) });
    for (const action of [() => github.pullRequest(7), () => github.ensurePullRequest(request)]) {
      await expect(action()).rejects.toBeInstanceOf(Error);
      await expect(action()).rejects.not.toBeInstanceOf(Unavailable);
    }
  });
  it('ignores a foreign fork with the same branch name before our own pull request', async () => {
    const calls: string[][] = [];
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
      calls.push([...execution.args]);
      return Promise.resolve(output(execution.args.includes('list')
        ? [{ ...pr, number: 8, isCrossRepository: true }, pr] : pr));
    } });
    await expect(github.ensurePullRequest(request)).resolves.toEqual(pr);
    expect(calls.filter(args => args.includes('edit'))).toHaveLength(1);
    expect(calls.filter(args => args.includes('view') || args.includes('edit')).every(args => args[2] === '7')).toBe(true);
    expect(calls.some(args => args.includes('create'))).toBe(false);
  });
  it('takes a verified draft out of draft once and rechecks a ready retry', async () => {
    let draft = true;
    const calls: string[] = [];
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: options => {
      const operation = options.args[1] ?? '';
      calls.push(operation);
      if (operation === 'ready') draft = false;
      return Promise.resolve(output({ ...pr, isDraft: draft }));
    } });
    await github.readyPullRequest(7, head);
    await github.readyPullRequest(7, head);
    expect(calls).toEqual(['view', 'ready', 'view']);
  });
  it.each(['head', 'closed', 'cross'])('never takes an unverified draft out of draft: %s', async fault => {
    const runner = vi.fn(() => Promise.resolve(output({ ...pr, isDraft: true,
      headRefOid: fault === 'head' ? mergeCommit : head, state: fault === 'closed' ? 'CLOSED' : 'OPEN',
      isCrossRepository: fault === 'cross' })));
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner });
    await expect(github.readyPullRequest(7, head)).rejects.toThrow();
    expect(runner).toHaveBeenCalledTimes(1);
  });
  it.each(['late', 'unavailable', 'changed'] as const)('handles a %s pull head using the actual branch before editing', async mode => {
    let views = 0;
    const waits: number[] = [];
    const mutations: string[] = [];
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      hub: { git: { run: () => Promise.resolve(`${mode === 'changed' ? 'b'.repeat(40) : head}\trefs/heads/${request.branch}\n`), resolveCommit: () => Promise.resolve(head) } },
      sleep: ms => { waits.push(ms); return Promise.resolve(); }, runner: execution => {
        if (execution.args.includes('view')) views++;
        if (execution.args.includes('edit')) mutations.push('edit');
        const stale = mode !== 'late' || views < 5;
        const value = { ...pr, headRefOid: stale ? 'b'.repeat(40) : head };
        return Promise.resolve(output(execution.args.includes('list') ? [value] : value));
      } });
    if (mode === 'late') {
      expect(await github.ensurePullRequest(request)).toEqual(pr);
      expect(mutations).toEqual(['edit']);
    } else {
      const operation = github.ensurePullRequest(request);
      if (mode === 'unavailable') await expect(operation).rejects.toBeInstanceOf(Unavailable);
      else await expect(operation).rejects.toThrow('head does not match');
      expect(mutations).toEqual([]);
    }
    expect(waits).toEqual(mode === 'changed' ? [] : [2000, 4000, 8000, 16000]);
  });
  it.each(['Ripcord/x', 'RIPCORD/x', 'ripcord//x', 'ripcord/x//y', 'ripcord/x.lock', 'ripcord/x.lock/y',
    'ripcord/x.', 'ripcord/.x', 'ripcord/x/..', 'ripcord/x\u007f', 'ripcord/x\u0001', 'ripcord/x@{1}'])('rejects invalid branch %j before a command', async branch => {
    const run = vi.fn(() => Promise.resolve(''));
    const github = new GitHub({ fork: 'example/fork', redact, hub: { git: { run, resolveCommit: () => Promise.resolve(head) } } });
    await expect(github.branchHead(branch)).rejects.toThrow('ripcord/');
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, branch, commit: head, expected: '' })).rejects.toThrow('ripcord/');
    expect(run).not.toHaveBeenCalled();
  });

  it('excludes cross-repository requests and nonmatching branches', async () => {
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      runner: () => Promise.resolve(output([pr, { ...pr, number: 8, isCrossRepository: true }, { ...pr, number: 9, headRefName: 'Ripcord/x' }])) });
    expect(await github.openPullRequests()).toEqual([pr]);
  });

  it.each(['cross', 'wrong-branch', 'wrong-head'])('does not mutate an unverified request (%s)', async mode => {
    const changes: string[] = [];
    const value = { ...pr, isCrossRepository: mode === 'cross', headRefName: mode === 'wrong-branch' ? 'other' : pr.headRefName,
      headRefOid: mode === 'wrong-head' ? 'b'.repeat(40) : head };
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
      if (execution.args.some(arg => ['edit', 'ready', 'merge', 'close'].includes(arg))) changes.push(execution.args.join(' '));
      return Promise.resolve(output(execution.args.includes('list') ? [value] : value));
    } });
    await expect(github.ensurePullRequest(request)).rejects.toThrow();
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).rejects.toThrow();
    if (mode !== 'wrong-head') await expect(github.closePullRequest(7)).rejects.toThrow();
    expect(changes).toEqual([]);
  });

  it('checks the head again before changing draft status', async () => {
    let views = 0;
    const changes: string[] = [];
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
      if (execution.args.includes('ready')) changes.push('ready');
      const value = { ...pr, isDraft: true, headRefOid: execution.args.includes('view') && ++views > 1 ? 'b'.repeat(40) : head };
      return Promise.resolve(output(execution.args.includes('list') ? [value] : value));
    } });
    await expect(github.ensurePullRequest(request)).rejects.toThrow('head does not match');
    expect(changes).toEqual([]);
  });

  it.each(['baseRefName', 'isDraft'] as const)('checks %s in the final read', async field => {
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
      const value = { ...pr, [field]: field === 'baseRefName' ? 'other' : true };
      return Promise.resolve(output(execution.args.includes('list') ? [value] : value));
    } });
    await expect(github.ensurePullRequest(request)).rejects.toThrow('base or draft');
  });

  it.each([false, true])('uses a temporary body file and removes it, including on failure (%s)', async fail => {
    const cwd = await temporary();
    const body = 'x'.repeat(33000);
    let bodyFile = '';
    const github = new GitHub({ fork: 'example/fork', redact, cwd, command: process.execPath, runner: async execution => {
      if (execution.args.includes('edit')) {
        expect(execution.args).not.toContain('--body');
        expect(execution.args).not.toContain(body);
        bodyFile = execution.args[execution.args.indexOf('--body-file') + 1] ?? '';
        const rel = relative(cwd, bodyFile);
        expect(isAbsolute(rel) || rel.startsWith('..')).toBe(true);
        expect(await readFile(bodyFile, 'utf8')).toBe(body);
        if (fail) return output({}, { exitCode: 1, stderr: 'publication rejected' });
      }
      return output(execution.args.includes('list') ? [pr] : pr);
    } });
    if (fail) await expect(github.ensurePullRequest({ ...request, body })).rejects.toThrow('publication rejected');
    else expect(await github.ensurePullRequest({ ...request, body })).toEqual(pr);
    expect(bodyFile).not.toBe('');
    await expect(readFile(bodyFile)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it.each(['Failed to connect', 'Could not connect to server', 'the remote end hung up unexpectedly', 'early EOF',
    'unexpected EOF', 'i/o timeout', 'was submitted too quickly', 'Connection timed out', 'Connection was reset'])('retries Git and gh transient failures: %s', async message => {
    const run = () => Promise.reject(new Error(message));
    const github = new GitHub({ fork: 'example/fork', redact, retryMs: 0, command: process.execPath,
      runner: () => Promise.resolve(output({}, { exitCode: 1, stderr: message })) });
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, branch: request.branch, commit: head, expected: '' })).rejects.toBeInstanceOf(Unavailable);
    await expect(github.closePullRequest(7)).rejects.toBeInstanceOf(Unavailable);
  });

  it.each(['EOF', 'context deadline exceeded', 'Client.Timeout exceeded', 'stream error',
    'Something went wrong while executing your query', 'network', 'HTTP 503'])('retries transient gh text only on failure: %s', async message => {
    const failed = new GitHub({ fork: 'example/fork', redact, retryMs: 0, command: process.execPath,
      runner: () => Promise.resolve(output({}, { exitCode: 1, stderr: message })) });
    await expect(failed.closePullRequest(7)).rejects.toBeInstanceOf(Unavailable);
    const runner = vi.fn<NonNullable<GitHubOptions['runner']>>(execution => Promise.resolve(output(execution.args.includes('view') ? pr : {}, { stderr: message })));
    const succeeded = new GitHub({ fork: 'example/fork', redact, retryMs: 0, command: process.execPath, runner });
    await expect(succeeded.closePullRequest(7)).resolves.toBe('CLOSED');
    expect(runner).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['base', { ...pr, baseRefName: 'other' }],
    ['head', { ...pr, headRefOid: 'b'.repeat(40) }],
    ['closed', { ...pr, state: 'CLOSED' }],
  ] as const)('does not retry a merge after the %s changed', async (_name, changed) => {
    const calls: string[] = [];
    let mergeCalls = 0;
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      now: () => 0, random: () => 0, retryMs: 5000, sleep: () => Promise.resolve(), runner: execution => {
        if (execution.args.includes('view')) {
          calls.push('view');
          return Promise.resolve(output(mergeCalls === 0 ? pr : changed));
        }
        calls.push('merge');
        mergeCalls++;
        return Promise.resolve(mergeCalls === 1 ? output({}, { exitCode: 1, stderr: 'HTTP 503' }) : output({}));
      } });
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).rejects.toBeInstanceOf(Unavailable);
    expect(calls).toEqual(['view', 'merge', 'view']);
    expect(mergeCalls).toBe(1);
  });

  it('returns the confirmed merge commit after a lost response without waiting or merging again', async () => {
    let state = 'OPEN';
    let mergeCalls = 0;
    const calls: string[] = [];
    const sleep = vi.fn(() => Promise.resolve());
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      now: () => 0, random: () => 0, retryMs: 300000, sleep, runner: execution => {
        if (execution.args.includes('view')) { calls.push('view'); return Promise.resolve(output({ ...pr, state, mergeCommit: state === 'MERGED' ? { oid: mergeCommit } : null })); }
        calls.push('merge');
        mergeCalls++;
        state = 'MERGED';
        return Promise.resolve(mergeCalls === 1 ? output({}, { exitCode: 1, stderr: 'EOF' }) : output({}));
      } });
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).resolves.toBe(mergeCommit);
    expect(mergeCalls).toBe(1);
    expect(calls).toEqual(['view', 'merge', 'view']);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('requires new checks and approval after a transient failure leaves the request open', async () => {
    const calls: string[] = [];
    let merges = 0;
    const sleep = vi.fn(() => Promise.resolve());
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      now: () => 0, random: () => 0, retryMs: 300000, sleep, runner: execution => {
        if (execution.args.includes('view')) { calls.push('view'); return Promise.resolve(output(pr)); }
        calls.push('merge');
        return Promise.resolve(++merges === 1 ? output({}, { exitCode: 1, stderr: 'HTTP 503' }) : output({}));
      } });
    const result = github.mergePullRequest({ number: 7, head, base: 'main' });
    await expect(result).rejects.toBeInstanceOf(Unavailable);
    await expect(result).rejects.toThrow('Repeat the undo checks and ask for approval again.');
    expect(calls).toEqual(['view', 'merge', 'view']);
    expect(merges).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each([
    ['wrong head', { ...pr, state: 'MERGED', headRefOid: 'b'.repeat(40), mergeCommit: { oid: mergeCommit } }],
    ['missing commit', { ...pr, state: 'MERGED', mergeCommit: null }],
    ['invalid commit', { ...pr, state: 'MERGED', mergeCommit: { oid: 'invalid' } }],
  ])('does not confirm a lost merge response with %s', async (_name, value) => {
    const calls: string[] = [];
    let attempted = false;
    const sleep = vi.fn(() => Promise.resolve());
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, sleep, runner: execution => {
      if (execution.args.includes('view')) { calls.push('view'); return Promise.resolve(output(attempted ? value : pr)); }
      attempted = true;
      calls.push('merge');
      return Promise.resolve(output({}, { exitCode: 1, stderr: 'EOF' }));
    } });
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).rejects.toBeInstanceOf(Unavailable);
    expect(calls).toEqual(['view', 'merge', 'view']);
    expect(sleep).not.toHaveBeenCalled();
  });

  it.each(['HTTP 503', 'Permission denied'])('does not retry a failed reconciliation read: %s', async stderr => {
    const calls: string[] = [];
    let attempted = false;
    const sleep = vi.fn(() => Promise.resolve());
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, sleep, runner: execution => {
      if (execution.args.includes('view')) {
        calls.push('view');
        return Promise.resolve(attempted ? output({}, { exitCode: 1, stderr }) : output(pr));
      }
      attempted = true;
      calls.push('merge');
      return Promise.resolve(output({}, { exitCode: 1, stderr: 'EOF' }));
    } });
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).rejects.toBeInstanceOf(Unavailable);
    expect(calls).toEqual(['view', 'merge', 'view']);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('returns an already merged request without another merge command', async () => {
    const runner = vi.fn(() => Promise.resolve(output({ ...pr, state: 'MERGED', mergeCommit: { oid: mergeCommit } })));
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner });
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).resolves.toBe(mergeCommit);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it('keeps retries for non-merge mutations', async () => {
    const calls: string[] = [];
    let closes = 0;
    const sleep = vi.fn(() => Promise.resolve());
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, sleep,
      now: () => 0, random: () => 0, runner: execution => {
        if (execution.args.includes('view')) { calls.push('view'); return Promise.resolve(output(pr)); }
        calls.push('close');
        return Promise.resolve(++closes === 1 ? output({}, { exitCode: 1, stderr: 'HTTP 503' }) : output({}));
      } });
    await expect(github.closePullRequest(7)).resolves.toBe('CLOSED');
    expect(calls).toEqual(['view', 'close', 'view', 'close']);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it.each(['OPEN', 'CLOSED', 'MERGED'])('rechecks a commented close after a lost response leaves it %s', async state => {
    const calls: string[] = [];
    let closes = 0;
    const github = new GitHub({ fork: 'example/fork', redact: createRedactor(['fixture-secret']), command: process.execPath,
      now: () => 0, random: () => 0, sleep: () => Promise.resolve(), runner: execution => {
        if (execution.args.includes('view')) {
          calls.push('view');
          return Promise.resolve(output({ ...pr, state: closes === 0 ? 'OPEN' : state }));
        }
        calls.push('close');
        expect(execution.args).toContain('Ripcord closed this: [redacted]');
        expect(execution.args.join(' ')).not.toContain('fixture-secret');
        return Promise.resolve(++closes === 1 ? output({}, { exitCode: 1, stderr: 'network connection lost' }) : output({}));
      } });
    await expect(github.closePullRequest(7, 'Ripcord closed this: fixture-secret')).resolves.toBe(state === 'MERGED' ? 'MERGED' : 'CLOSED');
    expect(calls).toEqual(state === 'OPEN' ? ['view', 'close', 'view', 'close'] : ['view', 'close', 'view']);
    expect(closes).toBe(state === 'OPEN' ? 2 : 1);
  });

  it('retries a transient verification read before closing the request', async () => {
    const calls: string[] = [];
    let views = 0;
    const sleep = vi.fn(() => Promise.resolve());
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, sleep,
      now: () => 0, random: () => 0, runner: execution => {
        if (execution.args.includes('view')) {
          calls.push('view');
          return Promise.resolve(++views === 1 ? output({}, { exitCode: 1, stderr: 'HTTP 503' }) : output(pr));
        }
        calls.push('close');
        return Promise.resolve(output({}));
      } });
    await expect(github.closePullRequest(7)).resolves.toBe('CLOSED');
    expect(calls).toEqual(['view', 'view', 'close']);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it.each(['CLOSED', 'MERGED'])('does not retry a close if its lost response already changed the state to %s', async state => {
    const calls: string[] = [];
    let attempted = false;
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      now: () => 0, random: () => 0, sleep: () => Promise.resolve(), runner: execution => {
        if (execution.args.includes('view')) {
          calls.push('view'); return Promise.resolve(output({ ...pr, state: attempted ? state : 'OPEN' }));
        }
        calls.push('close'); attempted = true;
        return Promise.resolve(output({}, { exitCode: 1, stderr: 'HTTP 503' }));
      } });
    await expect(github.closePullRequest(7)).resolves.toBe(state);
    expect(calls).toEqual(['view', 'close', 'view']);
  });

  it.each(['cross', 'wrong-branch'])('refuses a close retry when the request becomes %s', async fault => {
    const calls: string[] = [];
    let attempted = false;
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath,
      now: () => 0, random: () => 0, sleep: () => Promise.resolve(), runner: execution => {
        if (execution.args.includes('view')) {
          calls.push('view'); return Promise.resolve(output({ ...pr, isCrossRepository: attempted && fault === 'cross',
            headRefName: attempted && fault === 'wrong-branch' ? 'other' : pr.headRefName }));
        }
        calls.push('close'); attempted = true;
        return Promise.resolve(output({}, { exitCode: 1, stderr: 'HTTP 503' }));
      } });
    await expect(github.closePullRequest(7)).rejects.toThrow('ripcord/');
    expect(calls).toEqual(['view', 'close', 'view']);
  });

  it.each(['CLOSED', 'MERGED'])('closing a %s request is already complete', async state => {
    const runner = vi.fn(() => Promise.resolve(output({ ...pr, state, mergeCommit: state === 'MERGED' ? { oid: mergeCommit } : null })));
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner });
    await expect(github.closePullRequest(7)).resolves.toBe(state);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it.each(['close', 'merge'] as const)('reconciles %s after losing the successful response', async operation => {
    let state = 'OPEN';
    let changes = 0;
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
      if (execution.args.includes(operation)) {
        changes++;
        state = operation === 'close' ? 'CLOSED' : 'MERGED';
        return Promise.resolve(output({}, { exitCode: 1, stderr: 'response lost after mutation' }));
      }
      return Promise.resolve(output({ ...pr, state, mergeCommit: state === 'MERGED' ? { oid: mergeCommit } : null }));
    } });
    const act = () => operation === 'close' ? github.closePullRequest(7) : github.mergePullRequest({ number: 7, head, base: 'main' });
    await expect(act()).rejects.toThrow('response lost');
    await expect(act()).resolves.toBe(operation === 'close' ? 'CLOSED' : mergeCommit);
    expect(changes).toBe(1);
  });

  it.each([
    ['OPEN', head, 'other', 'base does not match'], ['MERGED', head, 'other', 'base does not match'],
    ['MERGED', 'b'.repeat(40), 'main', 'head does not match'], ['CLOSED', head, 'main', 'closed and cannot be merged'],
  ])('does not merge an invalid request: %s, %s, %s', async (state, headRefOid, baseRefName, error) => {
    const runner = vi.fn(() => Promise.resolve(output({ ...pr, state, headRefOid, baseRefName })));
    const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner });
    await expect(github.mergePullRequest({ number: 7, head, base: 'main' })).rejects.toThrow(error);
    expect(runner).toHaveBeenCalledTimes(1);
  });

  it.each(['CLOSED', 'MERGED'])('still requires OPEN in find, verified and openPullRequests (%s)', async state => {
    for (const closedList of [false, true]) {
      const changes: string[] = [];
      const github = new GitHub({ fork: 'example/fork', redact, command: process.execPath, runner: execution => {
        if (execution.args.some(arg => ['edit', 'ready', 'create'].includes(arg))) changes.push(execution.args.join(' '));
        const value = { ...pr, state };
        return Promise.resolve(output(execution.args.includes('list') ? [closedList ? value : pr] : value));
      } });
      await expect(github.ensurePullRequest(request)).rejects.toThrow();
      if (closedList) await expect(github.openPullRequests()).rejects.toThrow();
      expect(changes).toEqual([]);
    }
  });

  it('recognizes a Git time limit even when Git supplies a non-null exit code', async () => {
    let clock = 0;
    const run = (_args: readonly string[], options?: { timeoutMs?: number }): Promise<string> => {
      expect(options?.timeoutMs).toBe(30_000);
      clock = 30_000;
      return Promise.reject(new GitError('git push', 'Git did not complete successfully', 1));
    };
    const github = new GitHub({ fork: 'example/fork', redact, retryMs: 0, now: () => clock });
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, branch: request.branch, commit: head, expected: '' })).rejects.toBeInstanceOf(Unavailable);
  });

  it('classifies a transient Git diagnostic from full stderr rather than its shortened message', async () => {
    const failure = new GitError('git push', 'HTTP 503\nfatal: the remote refused it', 1);
    expect(transient(failure.message)).toBe(false);
    const run = () => Promise.reject(failure);
    const github = new GitHub({ fork: 'example/fork', redact, retryMs: 0 });
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } },
      branch: request.branch, commit: head, expected: '' })).rejects.toBeInstanceOf(Unavailable);
  });

  it('retries command time limits from both process interfaces', async () => {
    const github = new GitHub({ fork: 'example/fork', redact, retryMs: 0, command: process.execPath,
      runner: () => Promise.resolve(output({}, { exitCode: null, timedOut: true })) });
    const run = () => Promise.reject(new GitError('git push', 'Git did not complete successfully', null));
    await expect(github.pushBranch({ hub: { git: { run, resolveCommit: () => Promise.resolve(head) } }, branch: request.branch, commit: head, expected: '' })).rejects.toBeInstanceOf(Unavailable);
    await expect(github.closePullRequest(7)).rejects.toBeInstanceOf(Unavailable);
  });
});
