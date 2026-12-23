import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Unavailable, Verdict } from '../src/durable/index.js';
import { closeChange, undoChange } from '../src/pipeline/change.js';
import { closingFacts, closingWindow } from '../src/pipeline/finalize.js';
import { report, type Night } from '../src/pipeline/shift-state.js';
import { retrySurvey } from '../src/pipeline/survey-retry.js';
import { contextFor, evidenceName, factsFor, json, payload } from '../src/pipeline/state.js';
import { probe } from '../src/pipeline/probe.js';
import { probeAndRank } from '../src/pipeline/survey.js';
import { keptName } from '../src/pipeline/names.js';
import { changeLabel } from '../src/pipeline/texts.js';
import { planTests } from '../src/rehearse/own-tests.js';
import { gitUndo } from '../src/rehearse/revert.js';
import { runWitness } from '../src/rehearse/witness.js';
import { oldTest, ownTest, source, withRepo, type Repo } from './fixtures/repo.js';
import { runShift } from '../src/pipeline/shift.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';
import { createRedactor } from '../src/redact.js';

it('coalesces waiting reports and gives every caller a run started after its call', async () => {
  const world = await nightWorld(await temporary());
  const first = Promise.withResolvers<undefined>();
  const second = Promise.withResolvers<undefined>();
  const started = Promise.withResolvers<undefined>();
  let runs = 0;
  const onProgress = vi.fn(async () => {
    runs++;
    if (runs === 1) { started.resolve(undefined); await first.promise; }
    else await second.promise;
  });
  const shift = world.durable.ledger.startShift({ id: 'night', mode: 'live', baseCommit: 'a'.repeat(40), plannedEnd: '2030-01-02' });
  const night: Night = { tools: world.tools, shift, options: { ...world.tools, tools: world.tools, onProgress },
    progress: Promise.resolve(undefined), canary: 'unknown', idleMs: 0, stopped: 'time', signal: new AbortController().signal,
    base: shift.baseCommit, durationsMs: [], surveyed: true, failures: { message: '', count: 0 }, active: new Map(), lastProgress: 0, lastIdle: 0 };
  try {
    const running = report(night);
    await started.promise;
    const waiting = Array.from({ length: 100 }, () => report(night));
    first.resolve(undefined);
    await running;
    await Promise.resolve(undefined);
    expect(runs).toBe(2);
    second.resolve(undefined);
    await Promise.all(waiting);
    expect(runs).toBe(2);
  } finally { first.resolve(undefined); second.resolve(undefined); await night.progress; await world.close(); }
});

it('reads completed local evidence even after the GitHub closing window expired', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    const context = { tools: world.tools, item, shift: world.durable.ledger.requireShift(item.shift), change: result.facts.change };
    const window = closingWindow(world.tools);
    world.advance(120_001);
    await expect(window.attempt(() => Promise.resolve(undefined))).rejects.toThrow('closing window');
    const facts = await closingFacts(context, 'rejected');
    expect(facts.status).toBe('verified');
    expect(facts.final).toBe(result.facts.final);
    expect(facts.witness).toEqual(result.facts.witness);
  } finally { await world.close(); }
});

it.each(['finish', 'retire'] as const)('preserves every finished result when GitHub consumes the %s window', async mode => {
  const world = await nightWorld(await temporary(), { scenarios: ['unwitnessed', 'unwitnessed'] });
  try {
    const first = await world.addItem();
    const second = await world.addItem('night', 1);
    for (const item of [first, second]) {
      expect((await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' })).status).toBe('postponed');
    }
    world.tools.github.openPullRequests = () => {
      world.advance(120_001);
      return Promise.reject(new Unavailable('GitHub away'));
    };
    if (mode === 'retire') world.advance(3_600_001);
    await runShift({ ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: 'night', releaseLock: false,
      onShift: () => { if (mode === 'finish') world.advance(3_600_001); } });
    for (const item of [first, second]) {
      expect(world.durable.ledger.requireItem(item.key).outcome).toBe('unwitnessed');
      expect(await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts'))).toMatchObject({
        status: 'verified', witness: { verdict: 'silent' }, gate: { gate: { status: 'OK' } }, final: readyFacts().final,
      });
    }
  } finally { await world.close(); }
});

it.each(['permanent', 'outage'] as const)('distinguishes a %s failure to reopen a closed pull request', async kind => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const facts = readyFacts();
    const pull = facts.pull;
    if (!pull) throw new Error('Missing pull fixture');
    world.tools.github.pullRequest = () => Promise.resolve({ ...pull, state: 'CLOSED' });
    world.tools.github.reopenPullRequest = () => Promise.reject(kind === 'outage' ? new Unavailable('GitHub away') : new Error('Cannot reopen'));
    const result = await closeChange({ tools: world.tools, item, change: facts.change, shift: world.durable.ledger.requireShift(item.shift) }, facts);
    expect(result.status).toBe(kind === 'outage' ? 'postponed' : 'closed');
    if (kind === 'permanent') expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence: 'The pull request was closed and GitHub did not open it again.' });
  } finally { await world.close(); }
});

it.each(['MERGED', 'CLOSED', 'branch'] as const)('describes a person changing a pull request: %s', async state => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const facts = readyFacts();
    const pull = facts.pull;
    if (!pull) throw new Error('Missing pull fixture');
    world.tools.github.pullRequest = () => Promise.resolve({ ...pull, state: state === 'branch' ? 'OPEN' : state,
      baseRefName: state === 'branch' ? 'another' : pull.baseRefName });
    world.tools.github.reopenPullRequest = () => Promise.reject(new Error('Cannot reopen'));
    const result = await closeChange({ tools: world.tools, item, change: facts.change, shift: world.durable.ledger.requireShift(item.shift) }, facts);
    const action = state === 'MERGED' ? 'merged' : 'changed the branch of';
    expect(result.decision?.sentence).toBe(state === 'CLOSED' ? 'The pull request was closed and GitHub did not open it again.'
      : `Not checked: a person ${action} pull request #${String(pull.number)} during the night.`);
  } finally { await world.close(); }
});

it('recovers a completed higher attempt after the configured limit is lowered', async () => {
  const world = await nightWorld(await temporary());
  const prove = world.steps.proveSteps;
  world.steps.proveSteps = (context, attempt, written) => attempt === 1
    ? [{ id: 'trace', run: () => { throw new Verdict('Try again'); } }] : prove(context, attempt, written);
  try {
    const item = await world.addItem();
    await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'unknown' });
    world.tools.config = { ...world.tools.config, maxAttemptsPerChange: 1 };
    const facts = await factsFor(await contextFor(item, world.tools), 'rejected');
    expect(facts.attempts.map(attempt => attempt.number)).toEqual([1, 2]);
    expect(facts.status).toBe('verified');
    const rewrite = vi.spyOn(world.steps, 'writeSteps');
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    expect(rewrite).not.toHaveBeenCalled();
  } finally { await world.close(); }
});

async function preparationWorld(repo: Repo, commit: string) {
  const world = await nightWorld(repo.root);
  const change = await repo.change(commit);
  world.changes.splice(0, 1, change);
  world.tools.hub = repo.hub;
  world.tools.gitUndo = gitUndo;
  world.tools.suite.runWitness = runWitness;
  world.steps.probeSteps = probe;
  const added = await world.addItem();
  world.durable.ledger.updateItem(added.key, { payload: json({ ...payload(added), base: repo.head }) });
  return { world, item: world.durable.ledger.requireItem(added.key) };
}

async function movedTestUndo(repo: Repo, sideBranch: boolean, sourceConflict: boolean): Promise<string> {
  const before = 'test/a.test-d.ts', after = 'test/a.tst.ts';
  const older = oldTest + Array.from({ length: 10 }, (_, index) => `test('older ${String(index)}', () => {});\n`).join('');
  const removed = "test('removed older test', () => {});\n";
  const parent = await repo.commit('older tests', { [before]: older + removed });
  const commit = await repo.commit('remove an older test', { [before]: older, 'src/a.mjs': source(2) });
  if (sideBranch) {
    const branch = await repo.commit('side branch renames the older tests', {
      [before]: null, [after]: older + removed, 'src/a.mjs': source(1),
    }, [parent]);
    await repo.commit('merge renamed tests and later source work', { [after]: older, 'src/a.mjs': source(sourceConflict ? 3 : 2) }, [commit, branch]);
  } else {
    await repo.commit('rename tests', { [before]: null, [after]: older });
    await repo.commit('grow renamed tests', { [after]: older + Array.from({ length: 100 }, (_, index) =>
      `test('later unrelated coverage ${String(index)}', () => {});\n`).join('') });
  }
  return commit;
}

it.each([
  { sideBranch: false, sourceConflict: false },
  { sideBranch: true, sourceConflict: true },
  { sideBranch: true, sourceConflict: false },
])('compares Git paths with the trace, side branch=$sideBranch, source conflict=$sourceConflict', async ({ sideBranch, sourceConflict }) => {
  await withRepo(async repo => {
    const commit = await movedTestUndo(repo, sideBranch, sourceConflict);
    const { world, item } = await preparationWorld(repo, commit);
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    const tirion = vi.spyOn(world.tools, 'tirion');
    try {
      const folder = await repo.hub.folder(repo.head, { root: join(repo.root, 'raw-undo'), label: 'check' });
      let undo: Awaited<ReturnType<typeof gitUndo>>;
      const state = sideBranch && !sourceConflict ? 'clean' : 'conflict';
      try {
        undo = await gitUndo({ hub: repo.hub, base: repo.head, change: payload(item).change, folder, target: world.tools.target });
        expect(undo.state).toBe(state);
        if (sideBranch) expect(undo.files.tests).toContain('test/a.tst.ts');
        else expect(undo.conflicts.tests).toContain('test/a.test-d.ts');
        if (sourceConflict) expect(undo.conflicts.source).toContain('src/a.mjs');
        else expect(undo.conflicts.source).toEqual([]);
      } finally { await repo.hub.close(folder); }
      const context = await contextFor(item, world.tools);
      const snapshot = vi.spyOn(repo.hub, 'snapshot');
      await probeAndRank(world.tools, context.shift, 'survey', world.steps);
      expect(world.durable.ledger.events(0, { kind: 'probe-summary' }).map(row => row.message))
        .toEqual([state === 'clean' ? 'Git alone can undo 1 of 1 change. 0 conflict, 0 have nothing left to undo.'
          : 'Git alone can undo 0 of 1 change. 1 conflicts, 0 have nothing left to undo.']);
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      const reason = "Git's undo and the crew do not agree where a file of this change is now";
      const file = sideBranch ? 'test/a.tst.ts' : 'test/a.test-d.ts';
      expect(result.facts.undo).toMatchObject({ state, conflicts: undo.conflicts,
        disputed: [file], commit: null });
      const saved = await world.durable.journal.list({ taskId: item.key, status: 'succeeded' });
      expect(saved.find(row => row.stepId === 'revert')?.result).toMatchObject({
        state, conflicts: undo.conflicts, disputed: [file], commit: null,
      });
      expect(snapshot).not.toHaveBeenCalled();
      expect(await repo.hub.kept(keptName(item.shift, commit, 'git-undo'))).toBeUndefined();
      const revert = probe(context).find(step => step.id === 'revert');
      expect(await revert?.reconcile?.({})).toBeUndefined();
      expect(result.decision?.outcome).toBe('not_checked');
      expect(result.decision?.sentence).toContain(reason);
      expect(result.decision?.sentence).toBe(`Not checked: ${reason} (${file}).`);
      const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
      expect(event?.message).toBe(`${changeLabel(payload(item).change)} probe: ${result.decision?.sentence.slice('Not checked: '.length) ?? ''}`);
      expect(result.facts.attempts).toEqual([]);
      expect(planner).not.toHaveBeenCalled();
      expect(tirion).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
}, 90_000);

it('does not refuse a changed test that later work really deleted', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('edit a test', { 'test/a.mjs': oldTest + ownTest, 'src/a.mjs': source(2) });
    await repo.commit('delete the test', { 'test/a.mjs': null });
    const { world, item } = await preparationWorld(repo, commit);
    try {
      const context = await contextFor(item, world.tools);
      const revert = probe(context).find(step => step.id === 'revert');
      if (!revert) throw new Error('Missing revert step');
      const result = await revert.run({});
      expect(result).toMatchObject({ state: 'conflict', conflicts: { tests: ['test/a.mjs'] }, commit: null });
      expect(result).not.toHaveProperty('disputed');
    } finally { await world.close(); }
  });
}, 90_000);

it('keeps a clean test rename that Git follows accepted by the revert probe', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('edit a test', { 'test/a.mjs': oldTest + ownTest, 'src/a.mjs': source(2) });
    await repo.commit('rename the test without growing it', { 'test/a.mjs': null, 'test/b.mjs': oldTest + ownTest });
    const { world, item } = await preparationWorld(repo, commit);
    const undo = vi.spyOn(world.tools, 'gitUndo');
    try {
      const context = await contextFor(item, world.tools);
      const revert = probe(context).find(step => step.id === 'revert');
      if (!revert) throw new Error('Missing revert step');
      const result = await revert.run({}, new AbortController().signal);
      expect(result).toMatchObject({ state: 'clean' });
      expect(result).toHaveProperty('commit', expect.stringMatching(/^[a-f\d]{40}$/u));
      expect(result).not.toHaveProperty('disputed');
      expect(undo).toHaveBeenCalledOnce();
      await expect(undo.mock.results[0]?.value).resolves.toMatchObject({ state: 'clean', files: { tests: ['test/b.mjs'] } });
    } finally { await world.close(); }
  });
}, 90_000);

it.each(['source', 'deleted'] as const)('does not refuse a %s file merely because Git uses a new test path', async kind => {
  await withRepo(async repo => {
    let commit: string;
    if (kind === 'source') {
      await repo.commit('source helper', { 'src/helper.mjs': oldTest });
      commit = await repo.commit('edit source helper', { 'src/helper.mjs': oldTest + ownTest, 'src/a.mjs': source(2) });
      await repo.commit('move helper into tests', { 'src/helper.mjs': null, 'test/helper.mjs': oldTest + ownTest });
    } else {
      await repo.commit('old test folder', { 'test/old/b.mjs': oldTest, 'test/old/c.mjs': oldTest + ownTest });
      commit = await repo.commit('delete a test', { 'test/old/b.mjs': null, 'src/a.mjs': source(2) });
      await repo.commit('rename the folder', { 'test/old/c.mjs': null, 'test/new/c.mjs': oldTest + ownTest });
    }
    const { world, item } = await preparationWorld(repo, commit);
    const raw = vi.spyOn(world.tools, 'gitUndo');
    try {
      const context = await contextFor(item, world.tools);
      const revert = probe(context).find(step => step.id === 'revert');
      if (!revert) throw new Error('Missing revert step');
      const result = await revert.run({});
      expect(result).not.toHaveProperty('disputed');
      await expect(raw.mock.results[0]?.value).resolves.toMatchObject({
        files: { tests: [kind === 'source' ? 'test/helper.mjs' : 'test/new/b.mjs'] },
      });
    } finally { await world.close(); }
  });
}, 90_000);

async function splitTestUndo(repo: Repo, document?: 'split' | 'rename'): Promise<string> {
  const rows = (label: string, count: number) => Array.from({ length: count }, (_, index) => `test('${label} ${String(index)}', () => {});\n`).join('');
  const shared = oldTest + rows('shared', 30), first = rows('first', 20), second = rows('second', 15);
  const before = document ? 'docs/a.md' : 'test/a.mjs';
  const firstName = document ? 'docs/a-first.md' : 'test/a-first.mjs';
  const secondName = document ? 'docs/a-second.md' : 'test/a-second.mjs';
  const firstContent = document === 'rename' ? shared + first + second : shared + first;
  await repo.commit('older file', { [before]: shared + first + second + "test('removed older test', () => {});\n" });
  const commit = await repo.commit('remove older row', { [before]: shared + first + second, 'src/a.mjs': source(2) });
  await repo.commit('move the file', { [before]: null, [firstName]: firstContent, [secondName]: document === 'rename' ? null : shared + second });
  await repo.commit('grow first half and edit source', { [firstName]: firstContent + rows('later unrelated coverage', 400), 'src/a.mjs': source(3) });
  return commit;
}

type UnsafeMove = 'reused' | 'outside' | 'source' | 'side-outside' | 'side-document' | 'copy-outside' | 'split';
async function unsafeTestMove(repo: Repo, kind: UnsafeMove): Promise<string> {
  if (kind === 'split') return splitTestUndo(repo);
  const older = oldTest + Array.from({ length: 12 }, (_, index) => `// first ${String(index)}\n`).join('');
  const other = oldTest + Array.from({ length: 12 }, (_, index) => `// second ${String(index)}\n`).join('');
  const removed = "test('removed older test', () => {});\n";
  const parent = await repo.commit('older tests', { 'test/a.mjs': older + removed, 'test/b.mjs': other });
  const commit = await repo.commit('edit tests', { 'test/a.mjs': older + ownTest, 'test/b.mjs': other + ownTest, 'src/a.mjs': source(2) });
  let after = 'checks/a.mjs';
  if (kind === 'source') after = 'src/a.test.mjs';
  else if (kind === 'reused') after = 'test/c.mjs';
  else if (kind === 'side-document') after = 'docs/a.md';
  if (kind === 'side-outside' || kind === 'side-document') {
    const branch = await repo.commit('side branch moves tests', { 'test/a.mjs': null, [after]: older + removed,
      'test/b.mjs': other, 'src/a.mjs': source(1) }, [parent]);
    await repo.commit('merge moved tests', { [after]: older + ownTest, 'test/b.mjs': other + ownTest, 'src/a.mjs': source(2) }, [commit, branch]);
    return commit;
  }
  if (kind === 'copy-outside') {
    await repo.commit('copy tests outside', { [after]: older + ownTest });
    await repo.commit('delete the original', { 'test/a.mjs': null });
  } else await repo.commit('move first test', { 'test/a.mjs': null, [after]: older + ownTest });
  if (kind === 'reused') {
    await repo.commit('reuse first name for second test', { 'test/b.mjs': null, 'test/a.mjs': other + ownTest });
    await repo.commit('grow the first test', { [after]: older + ownTest + Array.from({ length: 200 }, (_, index) => `// later ${String(index)}\n`).join('') });
  }
  return commit;
}

it.each([
  { kind: 'reused', file: 'test/a.mjs' },
  { kind: 'outside', file: 'checks/a.mjs' },
  { kind: 'source', file: 'src/a.test.mjs' },
  { kind: 'side-outside', file: 'checks/a.mjs' },
  { kind: 'side-document', file: 'docs/a.md' },
  { kind: 'copy-outside', file: 'checks/a.mjs' },
  { kind: 'split', file: 'test/a-second.mjs' },
] as const)('refuses disputed Git paths: $kind', async ({ kind, file }) => {
  await withRepo(async repo => {
    const commit = await unsafeTestMove(repo, kind);
    const { world, item } = await preparationWorld(repo, commit);
    const run = vi.spyOn(repo.hub.git, 'run');
    const raw = vi.spyOn(world.tools, 'gitUndo');
    const tirion = vi.spyOn(world.tools, 'tirion');
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    const snapshot = vi.spyOn(repo.hub, 'snapshot');
    try {
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      expect(result.facts.undo?.disputed).toContain(file);
      expect(result.facts.undo?.disputed).toEqual([...new Set(result.facts.undo?.disputed)].sort((left, right) => left.localeCompare(right)));
      expect(result.facts.undo?.commit).toBeNull();
      expect(result.decision).toMatchObject({ outcome: 'not_checked' });
      expect(result.decision?.sentence).toContain("Git's undo and the crew do not agree where a file of this change is now");
      expect(result.decision?.sentence).toContain(file);
      const call = raw.mock.results[0];
      if (call?.type !== 'return') throw new Error('Missing Git undo result');
      const undo = await call.value;
      expect(result.facts.undo).toMatchObject({ state: undo.state, conflicts: undo.conflicts });
      if (kind === 'reused') expect(undo.conflicts.tests).toContain(file);
      else if (kind === 'source') expect(undo.files.source).toContain(file);
      else if (kind === 'side-document') expect(undo.documents).toContain(file);
      else if (kind === 'split') {
        expect(undo.conflicts.source).toContain('src/a.mjs');
        expect(undo.files.tests).toContain(file);
      } else expect(undo.kept).toEqual([file]);
      const queries = run.mock.calls.filter(([args]) => args.includes('ls-tree') && args.includes('--name-only'));
      const needsLookup = kind === 'side-outside' || kind === 'side-document' || kind === 'copy-outside' || kind === 'split';
      expect(queries).toHaveLength(needsLookup ? 3 : 2);
      expect(queries[0]?.[0][5]).toBe(commit);
      expect(queries[1]?.[0][5]).toBe(repo.head);
      if (needsLookup) expect(queries[2]?.[0]).toEqual(['--literal-pathspecs', 'ls-tree', '-r', '--name-only', '-z', repo.head, '--', file]);
      expect(result.facts.attempts).toEqual([]);
      expect(planner).not.toHaveBeenCalled();
      expect(tirion).not.toHaveBeenCalled();
      expect(snapshot).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
}, 90_000);

it.each(['split', 'rename'] as const)('accepts a document-only trace disagreement after a %s', async kind => {
  await withRepo(async repo => {
    const commit = await splitTestUndo(repo, kind);
    const { world, item } = await preparationWorld(repo, commit);
    const raw = vi.spyOn(world.tools, 'gitUndo');
    try {
      const context = await contextFor(item, world.tools);
      const revert = probe(context).find(step => step.id === 'revert');
      if (!revert) throw new Error('Missing revert step');
      const result = await revert.run({});
      expect(result).not.toHaveProperty('disputed');
      const call = raw.mock.results[0];
      if (call?.type !== 'return') throw new Error('Missing Git undo result');
      const undo = await call.value;
      if (kind === 'split') expect(undo.documents).toContain('docs/a-second.md');
      else expect(undo.kept).toContain('docs/a.md');
    } finally { await world.close(); }
  });
}, 90_000);

it('does not close a gone but disputed change during the survey', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('feature', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    await repo.commit('move source and tests outside configured folders', {
      'src/a.mjs': null, 'checks/source.mjs': source(2), 'test/a.mjs': null, 'checks/test.mjs': oldTest + ownTest,
    });
    const { world, item } = await preparationWorld(repo, commit);
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    try {
      const context = await contextFor(item, world.tools);
      await probeAndRank(world.tools, context.shift, 'survey', world.steps);
      expect(world.durable.ledger.requireItem(item.key).closed).toBeNull();
      expect(world.durable.ledger.events(0, { kind: 'probe-summary' }).map(row => row.message))
        .toEqual(['Git alone can undo 0 of 1 change. 0 conflict, 0 have nothing left to undo.']);
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      expect(result.facts.undo).toMatchObject({ state: 'gone', disputed: ['checks/test.mjs'], commit: null });
      expect(result.decision?.sentence).toBe("Not checked: Git's undo and the crew do not agree where a file of this change is now (checks/test.mjs).");
      expect(result.facts.attempts).toEqual([]);
      expect(planner).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
}, 90_000);

it.each(['test', 'data'] as const)('closes an already gone change with a large %s file', async kind => {
  await withRepo(async repo => {
    const file = kind === 'test' ? 'test/a.mjs' : 'data/values.bin';
    const huge = oldTest + '// padding\n'.repeat(480_000);
    await repo.commit('large older file', { [file]: huge });
    const commit = await repo.commit('edit large file', { 'test/a.mjs': oldTest + ownTest, 'src/a.mjs': source(2), [file]: huge + ownTest });
    await repo.commit('already undone source and tests', { 'test/a.mjs': oldTest, 'src/a.mjs': source(1), [file]: kind === 'test' ? huge : huge + ownTest });
    const { world, item } = await preparationWorld(repo, commit);
    const run = vi.spyOn(repo.hub.git, 'run');
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    try {
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      expect(result.facts.undo).toMatchObject({ state: 'gone', commit: null });
      expect(result.decision?.sentence).toBe('Nothing of the change is left on main.');
      expect(run.mock.calls.some(([args]) => args.includes('--ancestry-path'))).toBe(kind === 'data');
      expect(planner).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
}, 90_000);

it('keeps the real planTests refusal of a later changed test rename in a clean undo', async () => {
  await withRepo(async repo => {
    const commit = await repo.commit('rename tests', { 'test/a.mjs': null, 'test/b.mjs': oldTest, 'src/a.mjs': source(2) });
    await repo.commit('later test', { 'test/b.mjs': oldTest + "test('later', () => {});\n",
      'src/a.mjs': source(2) });
    const { world, item } = await preparationWorld(repo, commit);
    world.steps.probeSteps = context => probe(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: async (prior, signal) => {
        await planTests({ hub: repo.hub, base: context.base, change: context.change });
        return step.run(prior, signal);
      } });
    const planner = vi.spyOn(world.tools.crew, 'planUndo');
    const tirion = vi.spyOn(world.tools, 'tirion');
    try {
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      const sentence = 'Not checked: this change renamed a test file that later work changed (test/b.mjs).';
      expect(result.facts.undo?.state).toBe('clean');
      expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence });
      expect(world.durable.ledger.requireItem(item.key).reason).toBe(sentence);
      const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
      expect(event?.message).toBe(`${changeLabel(payload(item).change)} probe: ${sentence.slice('Not checked: '.length)}`);
      expect(event?.message).not.toContain('could not finish');
      expect(result.facts.attempts).toEqual([]);
      expect(planner).not.toHaveBeenCalled();
      expect(tirion).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
}, 90_000);

it.each([false, true])('keeps the first real preparation problem and the known-flaw warning: flaw=%s', async knownFlaw => {
  await withRepo(async repo => {
    const commit = await repo.commit('feature', { 'src/a.mjs': source(2), 'test/a.mjs': oldTest + ownTest });
    const base = repo.head;
    const invalid = await repo.commit('invalid prepared tests', { 'test/a.mjs': '' });
    const { world, item: added } = await preparationWorld(repo, commit);
    const change = { ...payload(added).change, flaw: knownFlaw ? 'GHSA-aaaa-bbbb-0001' : null, flawFrom: knownFlaw ? 'message' as const : null };
    world.durable.ledger.updateItem(added.key, { payload: json({ ...payload(added), base, change }) });
    const item = world.durable.ledger.requireItem(added.key);
    world.steps.probeSteps = context => [...probe(context).filter(step => step.id === 'revert'),
      { id: 'witness', run: async () => json(await runWitness({ hub: repo.hub, base, candidate: base, final: invalid,
        change, root: context.prepared.root, target: world.tools.target, baseline: context.baseline })) }];
    try {
      const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
      const rows = await world.durable.journal.list({ taskId: item.key, status: 'failed' });
      const evidence = JSON.parse(rows.find(row => row.stepId === 'witness')?.error ?? '{}') as { problems: string[] };
      expect(evidence.problems.length).toBeGreaterThan(0);
      const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
      expect(event?.message).toBe(`${changeLabel(change)} probe: ${evidence.problems[0] ?? ''}`);
      if (knownFlaw) {
        expect(result.decision?.outcome).toBe('brings_back');
        expect(result.decision?.sentence).toContain('Do not undo');
      } else {
        expect(result.decision?.outcome).toBe('not_checked');
        expect(result.decision?.sentence).toContain(evidence.problems[0]);
      }
      expect(result.facts.attempts).toEqual([]);
    } finally { await world.close(); }
  });
}, 90_000);

it.each([
  { reason: 'Candidate and final differ outside the change test files', files: ['src/a.mjs', 'src/b.mjs'] },
  { reason: 'Files of the change were ignored by Git', facts: { files: ['test/a.mjs', 'test/b.mjs'] } },
])('names files in the real preparation evidence shape: $reason', async evidence => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const steps = world.steps.probeSteps;
    world.steps.probeSteps = context => steps(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: () => { throw new Verdict(evidence); } });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    const reason = evidence.reason === 'Candidate and final differ outside the change test files'
      ? "Git's undo and the prepared tests do not agree about a file outside the tests of this change (src/a.mjs and 1 more)."
      : 'Files of the change were ignored by Git (test/a.mjs and 1 more).';
    expect(result.decision?.sentence).toBe(`Not checked: ${reason}`);
    const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
    expect(event?.message).toBe(`${changeLabel(payload(item).change)} probe: ${reason}`);
    expect(result.facts.attempts).toEqual([]);
  } finally { await world.close(); }
});

it.each([
  { file: 'test/b.mjs', character: 'x' },
  { file: 'test/' + 'b'.repeat(46) + '.mjs', character: 'x' },
  { file: 'test/b.mjs', character: '😀' },
  { file: 'test/' + 'b'.repeat(46) + '.mjs', character: '😀' },
])('keeps whole characters, location and reason in a quote: $file $character', async ({ file, character }) => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const line = character.repeat(150);
    const problem = `${file}:42: "${line}" is neither in today's file at this place nor a row that the change removed here.`;
    const steps = world.steps.probeSteps;
    world.steps.probeSteps = context => steps(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: () => { throw new Verdict({ reason: 'Test edits are not allowed', problems: [problem] }); } });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    const room = Math.min(60, 200 - 'Not checked: '.length - (problem.length - line.length));
    const short = problem.replace(line, character.repeat(Math.floor((room - 3) / character.length)) + '...');
    expect(result.decision?.sentence).toBe(`Not checked: ${short}`);
    expect(result.decision?.sentence.length).toBeLessThanOrEqual(200);
    const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
    expect(event?.message).toBe(`${changeLabel(payload(item).change)} probe: ${short}`);
    const failed = await world.durable.journal.list({ taskId: item.key, status: 'failed' });
    expect(failed.find(row => row.stepId === 'witness')?.error).toContain(line);
  } finally { await world.close(); }
});

it.each(['problem', 'reason'] as const)('redacts secrets before shortening a preparation %s', async kind => {
  const world = await nightWorld(await temporary());
  const secret = 'PRIVATE_SECRET_VALUE_CROSSING_THE_CUT';
  world.tools.redact = createRedactor([secret]);
  try {
    const item = await world.addItem();
    const problem = `test/a.mjs:42: "${'x'.repeat(45)}${secret}${'y'.repeat(100)}" is not an allowed test edit.`;
    const evidence = kind === 'problem' ? { problems: [problem] } : { reason: problem };
    const steps = world.steps.probeSteps;
    world.steps.probeSteps = context => steps(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: () => { throw new Verdict(evidence); } });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    const event = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).find(row => row.message.includes('probe:'));
    for (const text of [event?.message, result.decision?.sentence]) {
      expect(text).toContain('[redacted]');
      expect(text).not.toContain('PRIVATE');
      expect(text).not.toContain(secret);
    }
  } finally { await world.close(); }
});

it('normalizes and caps preparation sentences through the outcome decision', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const steps = world.steps.probeSteps;
    world.steps.probeSteps = context => steps(context).map(step => step.id !== 'witness' ? step : { ...step,
      run: () => { throw new Verdict({ problems: ['A\u0001guard\u2028changed — ' + 'x'.repeat(220)] }); } });
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.sentence).toBe('Not checked: A guard changed , ' + 'x'.repeat(166) + '...');
    expect(result.decision?.sentence).toHaveLength(200);
  } finally { await world.close(); }
});

it('closes a person-owned rollback branch without paying for another rewrite', async () => {
  const world = await nightWorld(await temporary());
  const prove = world.steps.proveSteps;
  const branch = `ripcord/undo-${world.changes[0]?.commit.slice(0, 10) ?? ''}`;
  world.steps.proveSteps = (context, attempt, written) => prove(context, attempt, written).map(step => step.id === 'publish'
    ? { id: step.id, run: () => { throw new Verdict({ reason: `Not checked: a person pushed to ${branch}.`, personPushed: branch }); } } : step);
  const writes = vi.spyOn(world.steps, 'writeSteps');
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence: `Not checked: a person pushed to ${branch}.` });
    expect(writes).toHaveBeenCalledOnce();
  } finally { await world.close(); }
});

it.each(['recovers', 'never succeeds'] as const)('pins no startup base before fetching: %s', async mode => {
  const world = await nightWorld(await temporary(), { scenarios: [], durationHours: 0.5 });
  let fetched = false;
  let calls = 0;
  const git = world.tools.hub.git.run.bind(world.tools.hub.git);
  world.tools.hub.fetch = () => {
    calls++;
    if (calls === 1 || mode === 'never succeeds') return Promise.reject(new Unavailable('Origin away'));
    fetched = true;
    return Promise.resolve();
  };
  world.tools.hub.git.run = (args, options) => {
    if (args.includes('rev-parse')) expect(fetched).toBe(true);
    return git(args, options);
  };
  try {
    const operation = runShift({ ...world.tools, tools: world.tools, steps: world.steps, releaseLock: false });
    if (mode === 'never succeeds') {
      await expect(operation).rejects.toThrow('The night ended before the first origin fetch succeeded');
      expect(world.durable.ledger.openShift('live')).toBeUndefined();
      expect(world.clock.now().getTime()).toBe(Date.parse('2030-01-01T00:30:00Z'));
    } else {
      expect((await operation).shift.baseCommit).toBe('b'.repeat(40));
      expect(calls).toBeGreaterThanOrEqual(2);
    }
  } finally { await world.close(); }
});

it('retries an initial survey in a thirty minute night until a fetch succeeds', async () => {
  const world = await nightWorld(await temporary());
  let calls = 0;
  try {
    const result = await retrySurvey(world.tools, new Date(world.clock.now().getTime() + 1_800_000).toISOString(), new AbortController().signal,
      () => ++calls === 1 ? Promise.reject(new Unavailable('fetch away')) : Promise.resolve('fetched'), () => undefined);
    expect(result).toBe('fetched');
    expect(calls).toBe(2);
  } finally { await world.close(); }
});
