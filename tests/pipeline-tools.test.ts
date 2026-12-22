import { mkdir, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config.js';
import { acquireInstanceLock, openDurable, ShiftLog } from '../src/durable/index.js';
import { branchName, changeName, commitAuthor, itemKey, keptName } from '../src/pipeline/names.js';
import { createEvidence, createTools, type Tools } from '../src/pipeline/tools.js';
import { SuiteQueue, suiteQueue } from '../src/rehearse/suite-queue.js';
import { runSuite } from '../src/rehearse/suite.js';
import { createRedactor } from '../src/redact.js';
import { target, withRepo } from './fixtures/repo.js';
import { baseCommit, changeCommit } from './fixtures/pipeline-data.js';
import { temporary } from './helpers.js';

describe('Pipeline names', () => {
  it('shares a branch across shifts but never kept names', () => {
    expect(changeName(changeCommit)).toBe('c-aaaaaaaaaa');
    expect(itemKey('night/1', changeCommit)).toBe('night/1/c-aaaaaaaaaa');
    expect(branchName(changeCommit)).toBe('ripcord/undo-aaaaaaaaaa');
    expect(keptName('night/1', changeCommit, 'git-undo')).toMatch(/^c-aaaaaaaaaa-[a-f\d]{8}-git-undo$/u);
    expect(keptName('night/1', changeCommit, 'candidate', 2)).toMatch(/-candidate-2$/u);
    expect(keptName('night/1', changeCommit, 'final', 2)).toMatch(/-final-2$/u);
    expect(keptName('night/1', changeCommit, 'final', 2)).not.toBe(keptName('night/2', changeCommit, 'final', 2));
    expect(keptName('night/1', changeCommit, 'final', 2)).toBe(keptName('night/1', changeCommit, 'final', 2));
    expect(commitAuthor).toEqual({ name: 'Ripcord', email: 'ripcord@ripcord.invalid' });
  });
  it('rejects invalid commits, attempts and empty shifts', () => {
    expect(() => changeName('--option')).toThrow();
    expect(() => itemKey('', changeCommit)).toThrow();
    expect(() => keptName('', changeCommit, 'git-undo')).toThrow();
    for (const attempt of [undefined, 0, -1, 1.5, NaN, Infinity]) {
      expect(() => keptName('s', changeCommit, 'candidate', attempt)).toThrow();
    }
  });
});

describe('Atomic JSON evidence', () => {
  it('writes below shift/change, returns portable relative names and redacts nested secrets', async () => {
    const root = join(await temporary(), 'evidence');
    const evidence = createEvidence(root, createRedactor(['private-token']));
    const path = await evidence.write('shift/change/facts.json', { words: 'private-token', list: ['private-token', 2, null] });
    expect(path).toBe('shift/change/facts.json');
    expect(await readFile(join(root, path), 'utf8')).not.toContain('private-token');
    expect(await evidence.read(path)).toMatchObject({ list: [expect.any(String), 2, null] });
    await evidence.write(path, { commit: baseCommit });
    expect(await evidence.read(path)).toEqual({ commit: baseCommit });
    expect(await readdir(join(root, 'shift', 'change'))).toEqual(['facts.json']);
  });

  it.each(['../bad/file.json', '/shift/change/file.json', 'C:/shift/file.json', 'shift\\change\\file.json',
    'shift/../file.json', 'shift/./file.json', 'shift//file.json', 'shift/change/file.', 'shift/change/NUL.json',
    'shift/change/file:stream', 'file.json'])('refuses unsafe path %s for reads and writes', async path => {
    const evidence = createEvidence(join(await temporary(), 'evidence'));
    await expect(evidence.write(path, null)).rejects.toThrow();
    await expect(evidence.read(path)).rejects.toThrow();
  });

  it('rejects non-JSON without replacing existing evidence and cleans a failed rename', async () => {
    const root = join(await temporary(), 'evidence');
    const evidence = createEvidence(root);
    const path = 'shift/change/facts.json';
    await evidence.write(path, 'original');
    for (const value of [undefined, NaN, Infinity, new Date(), { nested: undefined }, 1n]) {
      await expect(evidence.write(path, value)).rejects.toThrow();
      expect(await evidence.read(path)).toBe('original');
    }
    await mkdir(join(root, 'shift/change/directory.json'));
    await expect(evidence.write('shift/change/directory.json', null)).rejects.toThrow();
    expect((await readdir(join(root, 'shift/change'))).sort((a, b) => a.localeCompare(b))).toEqual(['directory.json', 'facts.json']);
  });
});

describe('Shared suite queue', () => {
  it('runs in arrival order with one active suite and recovers after rejection', async () => {
    const queue = new SuiteQueue();
    const release = Promise.withResolvers<undefined>();
    const order: number[] = [];
    const first = queue.run(async () => { order.push(1); await release.promise; throw new Error('suite failed'); });
    const failed = expect(first).rejects.toThrow('suite failed');
    const second = queue.run(() => { order.push(2); return Promise.resolve(2); });
    const third = queue.run(() => { order.push(3); return Promise.resolve(3); });
    await Promise.resolve(); expect(order).toEqual([1]);
    release.resolve(undefined); await failed;
    expect(await Promise.all([second, third])).toEqual([2, 3]);
    expect(order).toEqual([1, 2, 3]);
  });

  it('removes an aborted waiter immediately without waiting for the running suite', async () => {
    const queue = new SuiteQueue();
    const release = Promise.withResolvers<undefined>();
    const first = queue.run(() => release.promise);
    const controller = new AbortController();
    const operation = vi.fn(() => Promise.resolve());
    const cancelled = queue.run(operation, controller.signal);
    const rejected = expect(cancelled).rejects.toThrow('cancel waiter');
    const third = queue.run(() => Promise.resolve('third'));
    controller.abort(new Error('cancel waiter'));
    await rejected; expect(operation).not.toHaveBeenCalled();
    release.resolve(undefined); await first;
    expect(await third).toBe('third');
  });

  it('rejects a pre-aborted caller and releases a running caller only when it finishes', async () => {
    const queue = new SuiteQueue();
    const signal = AbortSignal.abort(new Error('already stopped'));
    const operation = vi.fn(() => Promise.resolve());
    await expect(queue.run(operation, signal)).rejects.toThrow('already stopped');
    expect(operation).not.toHaveBeenCalled();
    const controller = new AbortController();
    const release = Promise.withResolvers<undefined>();
    const started = Promise.withResolvers<undefined>();
    const first = queue.run(async () => { started.resolve(undefined); await release.promise; }, controller.signal);
    await started.promise;
    controller.abort();
    const second = queue.run(operation);
    await Promise.resolve(); expect(operation).not.toHaveBeenCalled();
    release.resolve(undefined); await first; await second;
    expect(operation).toHaveBeenCalledOnce();
  });

  it('routes real suite callers through the same queue', async () => {
    const spy = vi.spyOn(suiteQueue, 'run');
    try {
      const signal = AbortSignal.abort(new Error('do not start'));
      await expect(runSuite({ folder: 'does-not-exist', target, signal })).rejects.toThrow('do not start');
      expect(spy).toHaveBeenCalledWith(expect.any(Function), signal);
    } finally { spy.mockRestore(); }
  });
});

it('joins real helpers while retaining independently replaceable service stand-ins', async () => {
  await withRepo(async repo => {
    const root = await temporary();
    const lock = acquireInstanceLock(join(root, 'lock.db'));
    const durable = await openDurable({ lock, file: join(root, 'state.db'), outcomes: ['ready', 'not_checked'] });
    try {
      const config = loadConfig({}, root);
      const workspace: Tools['workspace'] = { hub: repo.hub, prepare: vi.fn(), sweep: vi.fn().mockResolvedValue([]) };
      const crew: Tools['crew'] = { matchAdvisory: vi.fn(), spentMicros: () => 0, spent: () => ({ microDollars: 0, unknownCalls: 0 }), rankChanges: vi.fn(), planUndo: vi.fn(), inspectUndo: vi.fn(), writeHeadline: vi.fn() };
      const github: Tools['github'] = { securityAdvisories: vi.fn(), branchHead: vi.fn(), pushBranch: vi.fn(), ensurePullRequest: vi.fn(), openPullRequests: vi.fn(), closePullRequest: vi.fn<Tools['github']['closePullRequest']>().mockResolvedValue('CLOSED'), mergePullRequest: vi.fn(), reopenPullRequest: vi.fn(), reanalyse: vi.fn() };
      const sonar: Tools['sonar'] = { assertProject: vi.fn(), waitForPullRequest: vi.fn(), gate: vi.fn(), issues: vi.fn() };
      const lessons: Tools['lessons'] = { recall: vi.fn(), remember: vi.fn(), close: vi.fn() };
      const clock: Tools['clock'] = { now: () => new Date('2026-12-22T00:00:00Z'), sleep: vi.fn() };
      const log = new ShiftLog(join(root, 'drill.log'));
      const tools = await createTools(config, target, { durable, workspace, crew, github, sonar, lessons, clock, log, stateRoot: root, randomId: () => 'fixture-marker' });
      expect(tools).toMatchObject({ config, target, durable, workspace, crew, github, sonar, lessons, clock, log });
      expect(tools.hub).toBe(repo.hub);
      expect(tools.randomId()).toBe('fixture-marker');
      expect(tools.suite.runSuite).toBe(runSuite);
      expect(await tools.changes.commitInfo(tools.hub, repo.head)).toMatchObject({ commit: repo.head });
      const path = await tools.evidence.write('shift/change/real.json', { commit: repo.head });
      expect(await tools.evidence.read(path)).toEqual({ commit: repo.head });
      tools.tirion = vi.fn();
      expect(typeof tools.tirion).toBe('function');
      await expect(createTools(config, target, { durable, workspace, lessons })).rejects.toThrow('explicit model price table');
    } finally { await durable.close(); lock.release(); }
  });
}, 90_000);
