import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { Lessons } from '../src/durable/lessons.js';
import { GitError } from '../src/git/git.js';
import { GitHub } from '../src/github/github.js';
import { lessonFacts } from '../src/report/collect-history.js';
import { renderMarkdown } from '../src/report/index.js';
import { fullNight } from './fixtures/report-night.js';
import { BudgetExceeded, Unavailable, Verdict } from '../src/durable/index.js';
import { closeChange, undoChange } from '../src/pipeline/change.js';
import { itemEvidence } from '../src/report/collect-journal.js';
import { collectedCard } from '../src/report/collect-card.js';
import { readyFacts, rewriteResult } from './fixtures/pipeline-data.js';
import { SnapshotRefused } from '../src/git/hub.js';
import { contextFor, evidenceName, factsFor, json } from '../src/pipeline/state.js';
import { meteredTools } from '../src/pipeline/meter.js';
import { nightWorld } from './fixtures/night-world.js';
import { temporary } from './helpers.js';

it('carries recalled plan lessons through closed facts to the report sentence', async () => {
  const root = await temporary();
  const world = await nightWorld(root);
  const file = join(root, 'lessons.sqlite');
  const lessons = await Lessons.open(file, 'owner/repo');
  try {
    const item = await world.addItem();
    const learned = await lessons.remember({ key: 'night/c-aaaaaaaaa1', files: ['src/a.mjs'], text: 'Keep the prefix.' });
    const write = world.steps.writeSteps;
    world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => step.id === 'plan' ? {
      ...step, run: async () => json({ files: context.change.files.source,
        lessonsUsed: (await lessons.recall(context.change.files.source)).map(lesson => lesson.id) }),
    } : step);
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.status).toBe('closed');
    expect(result.facts.lessonsUsed).toEqual([learned.id]);
    const closed = world.durable.ledger.requireItem(item.key);
    const card = collectedCard(closed, await itemEvidence(closed, [], world.tools.evidence));
    expect(card.lessonsUsed).toEqual([learned.id]);
    const report = { ...fullNight(), cards: [card], lessons: lessonFacts(file, item.shift, [card], 'owner/repo') };
    expect(report.lessons[0]?.usedBy).toEqual([card.name]);
    expect(renderMarkdown(report)).toContain('The planner read it before #100.');
  } finally { await lessons.close(); await world.close(); }
});

it.each([false, true])('keeps a GitHub push refusal through undoChange when saving Git evidence fails=%s', async failWrite => {
  const world = await nightWorld(await temporary());
  const stderr = 'remote: error: GH013: Repository rule violations found\nerror: failed to push some refs\nhint: Review repository rules';
  const failure = new GitError('git push --porcelain', stderr, 1);
  const git = { ...world.tools.hub.git, run: vi.fn(() => Promise.reject(failure)) };
  const github = new GitHub({ fork: 'owner/repo', redact: world.tools.redact });
  world.steps.writeSteps = () => [{ id: 'plan', run: async () => {
    await github.pushBranch({ hub: { git }, commit: 'a'.repeat(40), branch: 'ripcord/undo-a', expected: '' });
    return null;
  } }];
  const original = world.tools.evidence.write.bind(world.tools.evidence);
  const write = vi.spyOn(world.tools.evidence, 'write').mockImplementation((path, value) => {
    if (failWrite && path.includes('plan-git-')) return Promise.reject(new Error('Evidence disk is full'));
    return original(path, value);
  });
  try {
    const item = await world.addItem();
    await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(write).toHaveBeenCalledWith(expect.stringContaining('plan-git-'), {
      command: failure.command, stderr, exitCode: 1, timedOut: false, aborted: false,
    });
    if (!failWrite) {
      const saved = write.mock.calls.find(([path]) => path.includes('plan-git-'));
      if (!saved) throw new Error('Missing Git evidence');
      expect(await world.tools.evidence.read(saved[0])).toMatchObject({ stderr });
    }
    const events = world.durable.ledger.events();
    expect(events.filter(event => event.kind === 'crashed').map(event => event.message).join('\n')).toContain('GH013: Repository rule violations found');
    const warnings = events.filter(event => event.kind === 'git-evidence-failed');
    if (failWrite) {
      expect(warnings.length).toBeGreaterThan(0);
      expect(warnings.every(event => event.level === 'WARN' && event.message.includes('Evidence disk is full'))).toBe(true);
    } else expect(warnings).toEqual([]);
  } finally { await world.close(); }
});

it('joins recalled lesson ids from every journal attempt when closed evidence is absent', async () => {
  const world = await nightWorld(await temporary());
  const write = world.steps.writeSteps, prove = world.steps.proveSteps;
  world.steps.writeSteps = (context, attempt) => write(context, attempt).map(step => step.id === 'plan' ? {
    ...step, run: () => Promise.resolve(json({ files: context.change.files.source,
      lessonsUsed: attempt === 1 ? ['mem_first', 'mem_shared'] : ['mem_shared', 'mem_second'] })),
  } : step);
  world.steps.proveSteps = (context, attempt, written) => attempt === 1
    ? [{ id: 'trace', run: () => { throw new Verdict('Keep the later guard'); } }]
    : prove(context, attempt, written);
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    const rows = (await world.durable.journal.list({ taskId: item.key })).filter(row => row.stepId !== 'facts');
    const facts = await itemEvidence({ ...world.durable.ledger.requireItem(item.key), closed: null }, rows, world.tools.evidence);
    expect(facts.lessonsUsed).toEqual(['mem_first', 'mem_shared', 'mem_second']);
  } finally { await world.close(); }
});

it('keeps full Git diagnostics in evidence but not in shared step messages or the closed reason', async () => {
  const root = await temporary();
  const world = await nightWorld(root);
  const command = `git --work-tree ${root} diff`;
  const stderr = `first diagnostic\nfatal: cannot read ${join(root, 'src', 'a.mjs')}\n`;
  const failure = new GitError(command, stderr, 128, { subcommand: 'diff', gitDir: join(root, '.git'), workTree: root });
  world.steps.writeSteps = () => [{ id: 'plan', run: () => { throw failure; } }];
  const write = vi.spyOn(world.tools.evidence, 'write');
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(write).toHaveBeenCalledWith(expect.stringContaining('plan-git-'), {
      command, stderr, exitCode: 128, timedOut: false, aborted: false,
    });
    const messages = world.durable.ledger.events().map(event => event.message).join('\n');
    expect(messages).toContain('Git diff failed (exit 128)');
    expect(messages).not.toContain(root);
    expect(result.decision?.sentence).not.toContain(root);
  } finally { await world.close(); }
});

it('reads dependency names and check times saved by the real closure', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const facts = { ...readyFacts(), change: world.changes[0] ?? readyFacts().change,
      testedAt: '2030-01-01T00:03:00Z', checkMinutes: 2.5, lastStep: 'suite' };
    if (!facts.witness) throw new Error('Missing witness');
    facts.witness = { ...facts.witness, noticedCount: 125, verdict: 'tangled',
      damage: [{ age: 'later', commit: 'e'.repeat(40), title: 'Later route guard', file: 'route.test.ts', key: null, test: null, kind: 'file' }] };
    await closeChange({ tools: world.tools, item, change: facts.change,
      shift: world.durable.ledger.requireShift(item.shift) }, facts);
    const closed = world.durable.ledger.requireItem(item.key);
    const card = collectedCard(closed, await itemEvidence(closed,
      await world.durable.journal.list({ taskId: item.key }), world.tools.evidence));
    expect(card.blockedBy).toMatchObject([{ title: 'Later route guard' }]);
    expect(card.noticedCount).toBe(125);
    expect(card.testedAt).toBe(facts.testedAt);
    expect(card.checkMinutes).toBe(2.5);
    const withoutJournal = await itemEvidence(closed, [], world.tools.evidence);
    expect(withoutJournal.testedAt).toBe(facts.testedAt);
    expect(withoutJournal.checkMinutes).toBe(2.5);
  } finally { await world.close(); }
});

it.each(['revert', 'plan', 'rewrite', 'trace'])('closes typed budget exhaustion in %s without reporting a crash or retrying', async stage => {
  const world = await nightWorld(await temporary(), { onStep: (_name, step) => {
    if (step === stage) throw new BudgetExceeded();
  } });
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.status).toBe('closed');
    expect(result.facts.budgetExceeded).toBe(true);
    expect(world.durable.ledger.requireItem(item.key)).toMatchObject({ outcome: 'not_checked', reason: 'The money left for this night does not pay for another attempt.' });
    expect(world.durable.ledger.events().filter(event => event.kind === 'crashed')).toEqual([]);
    expect(world.durable.ledger.events().filter(event => event.kind === 'poisoned')).toMatchObject([
      { data: { step: stage, starts: 1, reason: 'The budget for this night is used up' } },
    ]);
    expect(await world.durable.journal.list({ taskId: item.key, status: 'failed' })).toEqual([]);
  } finally { await world.close(); }
});

it('retries a verdict, keeps its evidence and saves a lesson after success', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const remember = vi.spyOn(world.tools.lessons, 'remember');
    const original = world.steps.proveSteps;
    world.steps.proveSteps = (context, attempt, written) => attempt === 1
      ? [{ id: 'trace', run: () => { throw new Verdict({ reason: 'Lost the later guard' }); } }]
      : original(context, attempt, written);
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    expect(result.facts.attempts.map(attempt => attempt.result)).toEqual(['failed', 'passed']);
    expect(result.facts.attempts[0]?.why).toBe('Lost the later guard');
    expect(remember).toHaveBeenCalledExactlyOnceWith({ key: item.key, files: result.facts.change.files.source,
      text: 'Refused: Lost the later guard. What worked: Removed the feature. Kept the later fix.' });
  } finally { await world.close(); }
});

it.each(['The crew call exceeded its reservation', 'One question to the crew would have cost more than its cap of $1.00'])('does not store a cap refusal as a rollback lesson: %s', async reason => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const remember = vi.spyOn(world.tools.lessons, 'remember');
    const original = world.steps.proveSteps;
    world.steps.proveSteps = (context, attempt, written) => attempt === 1
      ? [{ id: 'inspect', run: () => { throw new Verdict(reason); } }]
      : original(context, attempt, written);
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    expect(result.facts.attempts.map(attempt => attempt.result)).toEqual(['failed', 'passed']);
    expect(remember).not.toHaveBeenCalled();
  } finally { await world.close(); }
});

it.each([
  ['Restored direct logging while preserving later timeout and HTTP/2 fixes. The logger tests failed before the fix. Unfinished tail',
    'Restored direct logging while preserving later timeout and HTTP/2 fixes. The logger tests failed before the fix.'],
  ['Restored logging. ' + 'Later work remains intact '.repeat(15) + '.', 'Restored logging.'],
  ['Restored ' + 'logging '.repeat(40) + '.', 'Restored ' + 'logging '.repeat(28).trimEnd() + ' ...'],
])('stores whole successful sentences within the lesson budget: %s', async (words, expected) => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const facts = readyFacts();
    const pull = facts.pull;
    if (!pull) throw new Error('Missing pull');
    world.tools.github.reopenPullRequest = () => Promise.resolve(pull);
    facts.attempts = [
      { number: 1, result: 'failed', step: 'trace', why: 'Lines of the change remain', minutes: 1, rewrite: null, final: null,
        evidence: { trace: { leftCount: 2, left: [{ file: 'lib/hooks.js', line: 37 }] } } },
      { number: 2, result: 'passed', step: 'sonar', why: null, evidence: null, minutes: 1,
        rewrite: { ...rewriteResult(), words }, final: facts.final },
    ];
    const remember = vi.spyOn(world.tools.lessons, 'remember');
    await closeChange({ tools: world.tools, item, change: facts.change, shift: world.durable.ledger.requireShift(item.shift) }, facts);
    expect(remember).toHaveBeenCalledWith({ key: item.key, files: facts.change.files.source,
      text: 'Refused: 2 lines of the change were still there, first lib/hooks.js:37. What worked: ' + expected });
    expect(remember.mock.calls[0]?.[0].text.length).toBeLessThanOrEqual(400);
    expect(expected.length).toBeLessThanOrEqual(240);
  } finally { await world.close(); }
});

it('keeps a failed inspection and its location in the facts handed to report consumers', async () => {
  const world = await nightWorld(await temporary());
  const inspection = { verdict: 'objection', sawWholeDiff: true, side: 'base', file: 'src/a.mjs', line: 1,
    failingCase: 'Later guard lost', text: 'Keep the guard', traceId: 'inspector-trace' } as const;
  const proveSteps = world.steps.proveSteps;
  world.steps.proveSteps = (...args) => proveSteps(...args).map(step => step.id !== 'inspect' ? step : {
    ...step, run: () => { throw new Verdict({ reason: 'Inspector objection', inspection }); },
  });
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('gave_up');
    expect(result.facts.inspection).toEqual(inspection);
    expect(await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts'))).toMatchObject({ inspection });
  } finally { await world.close(); }
});

it('keeps a named overload delay without spending an attempt', async () => {
  let down = true;
  const world = await nightWorld(await temporary(), { onStep: (_name, step) => {
    if (step === 'rewrite' && down) throw new Unavailable('The model server is overloaded', 359000);
  } });
  try {
    const item = await world.addItem();
    const first = await undoChange({ item, tools: world.tools, steps: world.steps });
    expect(first.status).toBe('postponed');
    expect(Date.parse(world.durable.ledger.requireItem(item.key).notBefore ?? '') - world.clock.now().getTime()).toBeGreaterThanOrEqual(359000);
    expect(world.durable.ledger.events().some(event => event.message === 'The model server is overloaded. #100 waits 6 min.')).toBe(true);
    down = false;
    const second = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(second.facts.attempts).toHaveLength(1);
    expect(second.decision?.outcome).toBe('ready');
  } finally { await world.close(); }
});

it('recovers the final commit of a failed attempt from its kept name', async () => {
  const world = await nightWorld(await temporary(), { scenarios: ['gave_up'] });
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('gave_up');
    expect(result.facts.final).toBe('c'.repeat(40));
    expect((await factsFor(await contextFor(item, world.tools), 'rejected')).attempts).toHaveLength(2);
  } finally { await world.close(); }
});

it('treats a refused snapshot as feedback for the next attempt', async () => {
  const world = await nightWorld(await temporary(), { onStep: (_name, step, attempt) => {
    if (step === 'rewrite' && attempt === 1) throw new SnapshotRefused('Git could not add a new link');
  } });
  try {
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    expect(result.facts.attempts[0]?.why).toBe('Git could not add a new link');
    expect(world.durable.ledger.events().some(event => event.kind === 'step-result' && event.message.includes('Git could not add a new link'))).toBe(true);
  } finally { await world.close(); }
});

it('closes and warns without losing verified evidence when only lesson storage fails', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const original = world.steps.proveSteps;
    world.steps.proveSteps = (context, attempt, written) => attempt === 1
      ? [{ id: 'trace', run: () => { throw new Verdict({ reason: 'Lost a guard' }); } }]
      : original(context, attempt, written);
    const remember = vi.spyOn(world.tools.lessons, 'remember').mockRejectedValueOnce(new Unavailable('Lesson store offline'));
    expect((await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' })).decision?.outcome).toBe('ready');
    expect(world.durable.ledger.requireItem(item.key).closed).not.toBeNull();
    expect(remember).toHaveBeenCalledOnce();
    expect(world.durable.ledger.events(0, { item: item.key, kind: 'lesson-save-failed' })).toHaveLength(1);
  } finally { await world.close(); }
});

it('postpones preparation while another item holds the remaining budget', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    const other = world.durable.ledger.addItem({ shift: item.shift, name: 'other', title: 'Other work', payload: null });
    const budget = world.tools.config.maxUsdBudget * 1_000_000;
    world.durable.ledger.reserve({ id: 'other-work', item: other.key, source: 'tirion', capMicros: budget, budgetMicros: budget });
    const prepare = world.tools.workspace.prepare;
    world.tools.workspace.prepare = async base => {
      await meteredTools(world.tools, item.key).crew.rankChanges([]);
      return prepare(base);
    };
    const first = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    expect(first.status).toBe('postponed');
    expect(first.facts.budgetExceeded).toBe(false);
    expect(first.facts.unavailable).toBe('Other work has reserved the rest of the budget');
    expect(world.durable.ledger.requireItem(item.key).closed).toBeNull();
    expect(await world.durable.journal.list({ taskId: item.key })).toEqual([]);
    world.durable.ledger.settle('other-work', 0);
    expect((await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' })).decision?.outcome).toBe('ready');
    expect(world.durable.ledger.events().some(event => ['crashed', 'poisoned'].includes(event.kind))).toBe(false);
  } finally { await world.close(); }
});

it('records an unknown crew price without inventing spent money', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    let unknownCalls = 0;
    world.tools.crew.spent = () => ({ microDollars: 0, unknownCalls });
    world.tools.crew.rankChanges = () => { unknownCalls += 1; return Promise.resolve({ order: [], source: 'crew', repaired: [] }); };
    const ledger = world.durable.ledger;
    const settle = ledger.settle.bind(ledger);
    const settlement = vi.spyOn(ledger, 'settle').mockImplementation((id, micros) => {
      expect(ledger.events(0, { item: item.key, kind: 'cost-unknown' }).map(event => event.data))
        .toContainEqual({ reservation: id, costKnown: false });
      expect(ledger.reservations(item.key, id)[0]?.settled).toBeNull();
      settle(id, micros);
    });
    await meteredTools(world.tools, item.key).crew.rankChanges([]);
    expect(settlement).toHaveBeenCalledOnce();
    expect(world.durable.ledger.spentMicros('night')).toBe(0);
    expect(world.durable.ledger.events(0, { item: item.key, kind: 'cost-unknown' })).toHaveLength(1);
  } finally { await world.close(); }
});

it('settles a crew reservation even when the call throws', async () => {
  const world = await nightWorld(await temporary());
  try {
    const item = await world.addItem();
    let spent = 0;
    world.tools.crew.spent = () => ({ microDollars: spent, unknownCalls: 0 });
    world.tools.crew.spentMicros = () => spent;
    world.tools.crew.rankChanges = () => { spent += 17; return Promise.reject(new Unavailable('offline')); };
    await expect(meteredTools(world.tools, item.key).crew.rankChanges([])).rejects.toThrow('offline');
    expect(world.durable.ledger.spentMicros('night')).toBe(17);
  } finally { await world.close(); }
});
