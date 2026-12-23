import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Verdict } from '../../src/durable/index.js';
import { undoChange } from '../../src/pipeline/change.js';
import { givenUp, sameRefusal } from '../../src/pipeline/refusals.js';
import { attemptReservation, beginAttemptReservation, meteredTools, releaseUnusedAttemptReservations,
  takeTirionReservation, withAttemptReservation } from '../../src/pipeline/meter.js';
import { probeAndRank, probeProgress } from '../../src/pipeline/survey.js';
import { pullRequestBody, rewriteTask, testsTask } from '../../src/pipeline/texts.js';
import type { AttemptFacts } from '../../src/pipeline/tools.js';
import { readyFacts, rewriteInput } from './pipeline-data.js';
import { nightWorld } from './night-world.js';

type World = Awaited<ReturnType<typeof nightWorld>>;
async function withNight(run: (world: World) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), 'ripcord-completion-'));
  const world = await nightWorld(root);
  try { await run(world); }
  finally { await world.close(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 }); }
}
function refused(number: number, step: string, evidence: AttemptFacts['evidence']): AttemptFacts {
  return { number, step, evidence, result: 'failed', why: 'Refused', minutes: 0, rewrite: null, final: null };
}
function refusalIdentity(): Promise<void> {
  const trace = (line: number, text = 'feature'): AttemptFacts['evidence'] => ({ trace: { left: [{ file: 'src/a.mjs', line, text }] } });
  const first = refused(1, 'trace', trace(10));
  assert.equal(sameRefusal([first, refused(2, 'trace', trace(40))]), true);
  assert.equal(sameRefusal([first, refused(2, 'trace', trace(40, 'different'))]), false);
  assert.equal(sameRefusal([first, refused(3, 'trace', trace(10))]), false);
  assert.equal(sameRefusal([first, refused(2, 'tests', trace(10))]), false);
  const tests = (line: number, text = 'changed'): AttemptFacts['evidence'] => ({ facts: {
    problems: [`test/a.mjs:${String(line)}: text outside the lines of this change was edited.`],
    added: [{ file: 'test/a.mjs', line, text }] } });
  assert.equal(sameRefusal([refused(1, 'tests', tests(10)), refused(2, 'tests', tests(20))]), true);
  assert.equal(sameRefusal([refused(1, 'tests', tests(10)), refused(2, 'tests', tests(20, 'different'))]), false);
  const suite = (key: string): AttemptFacts['evidence'] => ({ witness: { damage: [{ key, commit: 'later' }], verdict: 'damaged', checks: [] } });
  assert.equal(sameRefusal([refused(1, 'suite', suite('one')), refused(2, 'suite', suite('two'))]), false);
  const sonar = (key: string, line: number): AttemptFacts['evidence'] => ({ gate: { gate: { status: 'ERROR' },
    issues: [{ key, line, file: 'src/a.mjs', message: 'Bug', rule: 'bug' }] } });
  assert.equal(sameRefusal([refused(1, 'sonar', sonar('one', 10)), refused(2, 'sonar', sonar('two', 20))]), true);
  return Promise.resolve();
}
async function repeatedRefusal(): Promise<void> {
  await withNight(async world => {
    world.tools.config = { ...world.tools.config, maxAttemptsPerChange: 4 };
    world.steps.proveSteps = (_context, attempt) => [{ id: 'trace', run: () => {
      throw new Verdict({ reason: 'Lines of the change remain', trace: {
        left: [{ file: 'src/a.mjs', line: attempt * 10, text: 'const feature = true;' }], untraceable: [] } });
    } }];
    const item = await world.addItem();
    const result = await undoChange({ item, tools: world.tools, steps: world.steps, canary: 'rejected' });
    assert.equal(result.decision?.outcome, 'gave_up');
    assert.equal(result.facts.attempts.length, 2);
    assert.match(result.decision.sentence, /Given up after 2 attempts.*src\/a.mjs:20/u);
    assert.equal(world.durable.ledger.startsOf(item.key, 'write-3', 'plan'), 0);
    const lines = world.durable.ledger.events(0, { item: item.key, kind: 'step-result' }).map(row => row.message);
    assert.ok(lines.some(line => line === '#100 attempt 1: 1 line of the change was still there, first src/a.mjs:10.'));
    assert.ok(lines.every(line => !line.includes('could not finish')));
  });
}
async function wholeAttempt(): Promise<void> {
  await withNight(async world => {
    const item = await world.addItem(); const { ledger } = world.durable;
    let spent = 0;
    world.tools.crew.spentMicros = () => spent;
    world.tools.crew.spent = () => ({ microDollars: spent, unknownCalls: 0 });
    world.tools.crew.planUndo = () => {
      assert.equal(ledger.spentMicros(item.shift), attemptReservation(world.tools));
      spent += 17;
      return Promise.resolve({ mustGo: [], mustStay: [], trap: 'keep later work', files: [], traceId: 'plan' });
    };
    await withAttemptReservation(world.tools, item.key, 1, async () => {
      assert.equal(ledger.spentMicros(item.shift), attemptReservation(world.tools));
      await meteredTools(world.tools, item.key).crew.planUndo({ change: world.changes[0] ?? readyFacts().change,
        base: 'a'.repeat(40), allowedFiles: [], diff: '', conflict: null, laterCommits: [], feedback: null, lessons: [] });
      const tirion = takeTirionReservation(world.tools, item.key, 'unused-direct-reservation');
      assert.ok(tirion.cap > 0);
      assert.equal(ledger.reservations(item.key, '').length, 5);
      ledger.settle(tirion.id, 23);
    });
    assert.equal(ledger.spentMicros(item.shift), 40);
    assert.ok(ledger.reservations(item.key, '').every(slot => slot.settled !== null));
    beginAttemptReservation(world.tools, item.key, 2);
    const interrupted = takeTirionReservation(world.tools, item.key, 'interrupted');
    releaseUnusedAttemptReservations(world.tools, item.shift);
    assert.equal(ledger.settleOpen(item.shift).micros, interrupted.cap);
    assert.equal(ledger.spentMicros(item.shift), 40 + interrupted.cap);
  });
}
async function parallelReservations(): Promise<void> {
  await withNight(async world => {
    world.tools.config = { ...world.tools.config, workers: 2 };
    const item = await world.addItem();
    const releaseFirst = beginAttemptReservation(world.tools, item.key, 1);
    try {
      const other = world.durable.ledger.addItem({ shift: item.shift, name: 'other', title: 'Other change', payload: {} });
      const releaseOther = beginAttemptReservation(world.tools, other.key, 1);
      try {
        assert.equal(world.durable.ledger.spentMicros(item.shift), 2 * attemptReservation(world.tools));
        assert.ok(world.durable.ledger.spentMicros(item.shift) <= world.tools.config.maxUsdBudget * 1_000_000);
      } finally { releaseOther(); }
    } finally { releaseFirst(); }
    assert.equal(world.durable.ledger.spentMicros(item.shift), 0);
  });
}
async function probeLogging(): Promise<void> {
  await withNight(async world => {
    const item = await world.addItem();
    const probe = world.steps.probeSteps;
    world.steps.probeSteps = context => probe(context).map(step => step.id === 'witness' ? { ...step, run: () => Promise.resolve(null) } : step);
    const shift = world.durable.ledger.requireShift(item.shift);
    await probeAndRank(world.tools, shift, 'survey', world.steps);
    await probeAndRank(world.tools, shift, 'survey', world.steps);
    assert.equal(world.durable.ledger.events(0, { kind: 'probe-summary' }).length, 1);
    assert.equal(world.durable.ledger.events(0, { kind: 'step-result' }).length, 0);
    assert.equal(probeProgress([...Array<string>(22).fill('clean'), ...Array<string>(28).fill('conflict')], 121),
      '50 of 121 tried: Git can undo 22, 28 conflict.');
  });
}
function promptEvidence(): Promise<void> {
  const remaining = { lines: [{ file: 'src/a.mjs', line: 7, text: 'const feature = true;' }], omitted: 13 };
  const task = rewriteTask({ ...rewriteInput(), remaining });
  assert.ok(task.includes("Lines of today's files that this change wrote. Each one must be gone or have its old text back:"));
  assert.ok(task.includes(JSON.stringify(remaining)));
  const permissions = { tests: [{ file: 'test/a.mjs', name: '`errors ${count}`' }], shared: [], rule: 'Only the listed shared lines may be recounted.' };
  assert.ok(testsTask({ change: readyFacts().change, files: [], conflicts: {}, feedback: null, commands: [],
    markerId: 'fixed-marker-1234', permissions }).includes(JSON.stringify(permissions)));
  const facts = readyFacts();
  facts.attempts = [1, 2].map(number => refused(number, 'tests', { facts: { problems: ['test/a.mjs:120: foreign assertion', 'test/b.mjs:4: later test'] } }));
  assert.equal(givenUp(facts), 'Given up after 2 attempts. Each one had to edit a test line of later work (test/a.mjs:120 and 1 more), which the crew may not do.');
  assert.ok(pullRequestBody({ change: facts.change, noticed: [], noticedCount: 0, attempt: 2, base: facts.change.parent,
    sessionId: 'session', flaw: null, recounted: [{ file: 'test/a.mjs', line: 8, old: 'const count = 97;', new: 'const count = 96;' }] })
    .includes('Recounted: test/a.mjs:8, 97 became 96.'));
  return Promise.resolve();
}
export const completionCases: [string, () => Promise<void>][] = [
  ['refusal identity ignores only moved lines and transient issue ids', refusalIdentity],
  ['two equal refusals prevent a third attempt', repeatedRefusal],
  ['a whole attempt is reserved before its brief and unused slots are released', wholeAttempt],
  ['whole attempts leave room for both configured workers', parallelReservations],
  ['conflict probes stay quiet and completed probes are not logged twice', probeLogging],
  ['tasks and pull requests carry source-line and recount evidence as data', promptEvidence],
];
