import { expect, it, vi } from 'vitest';
import { Unavailable } from '../src/durable/index.js';
import { refusalDescription, sameRefusal } from '../src/pipeline/refusals.js';
import type { AttemptFacts } from '../src/pipeline/tools.js';
import { prove } from '../src/pipeline/prove.js';
import { emptyFacts } from '../src/pipeline/state.js';
import { collectedCard } from '../src/report/collect-card.js';
import { renderCard } from '../src/report/index.js';
import type { Trace } from '../src/rehearse/trace.js';
import { fullNight } from './fixtures/report-night.js';
import { testBase, noticingTest, execute, noFolders, step, withWorld, written, verdictOf } from './fixtures/pipeline-world.js';

it('traces, measures, inspects and publishes exactly the final commit', async () => {
  await withWorld(async world => {
    const input = await written(world);
    const results = await execute(prove(world.context, input));
    expect(results.trace).toMatchObject({ left: [], sameAsGit: true });
    expect(results.suite).toMatchObject({ verdict: 'exact', same: 1, noticedCount: 1 });
    expect(results.inspect).toMatchObject({ verdict: 'no_objection' });
    expect(results.sonar).toMatchObject({ commit: world.state.head, gate: { status: 'OK' } });
    expect(world.tools.sonar.waitForPullRequest).toHaveBeenCalledWith({ number: 12, commit: world.state.head, timeoutMs: 180_000 });
    expect(world.tools.github.ensurePullRequest).toHaveBeenCalledWith(expect.objectContaining({ title: 'Undo #7381: Feature', draft: false }));
    const repeated = await step(prove(world.context, input), 'publish').run(results);
    expect(repeated).toEqual(results.publish);
    expect(world.tools.github.ensurePullRequest).toHaveBeenCalledTimes(2);
    await noFolders(world);
  });
}, 90_000);

it('counts and fingerprints all retained lines, including progress after twenty', async () => {
  await withWorld(async world => {
    const input = await written(world);
    const trace = world.tools.traceOf;
    let tail = 'first tail';
    world.tools.traceOf = async options => ({ ...await trace(options), left: Array.from({ length: 35 }, (_, index) => ({
      file: 'src/a.mjs', line: index + 1, text: index === 34 ? tail : `line ${String(index)}`,
    })) });
    const first = await verdictOf(step(prove(world.context, input), 'trace').run({}));
    tail = 'different tail';
    const second = await verdictOf(step(prove(world.context, input), 'trace').run({}));
    expect(first.trace).toMatchObject({ leftCount: 35 });
    const saved = first.trace;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Missing trace');
    expect(saved.leftHash).toMatch(/^[a-f0-9]{16}$/u);
    expect(saved.left).toHaveLength(20);
    expect(refusalDescription('trace', first)).toContain('35 lines of the change were still there');
    const attempt = (number: number, evidence: AttemptFacts['evidence']): AttemptFacts => ({
      number, evidence, step: 'trace', result: 'failed', why: 'trace', minutes: 0, rewrite: null, final: null,
    });
    expect(sameRefusal([attempt(1, first), attempt(2, first)])).toBe(true);
    expect(sameRefusal([attempt(1, first), attempt(2, second)])).toBe(false);
    const legacy = { trace: { left: [{ file: 'src/a.mjs', line: 1, text: 'old' }] } };
    expect(sameRefusal([attempt(1, legacy), attempt(2, legacy)])).toBe(true);
    expect(refusalDescription('trace', legacy)).toContain('1 line of the change was still there');
  });
}, 90_000);

it('stores the full new-line count beside its shortened preview', async () => {
  await withWorld(async world => {
    const input = await written(world);
    const added = Array.from({ length: 35 }, (_, index) => `export const extra${String(index)} = true;\n`).join('');
    const commit = await world.repo.commit('undo with new source', { 'src/a.mjs': 'export const value = 1;\n'
      + Array.from({ length: 8 }, (_, index) => `export const pad${String(index)} = 0;\n`).join('') + added });
    input.tests = { commit };
    const saved = await step(prove(world.context, input), 'trace').run({});
    expect(saved).toMatchObject({ addedCount: 35, left: [] });
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Missing trace');
    expect(saved.added).toHaveLength(20);
    const facts = emptyFacts(world.context.change, 'unknown');
    facts.trace = saved as unknown as Trace;
    const card = collectedCard({ ...world.context.item, payload: { base: world.context.base } }, facts);
    expect(card.trace?.addedCount).toBe(35);
    expect(renderCard(card, fullNight())).toContain('and 23 more');
  });
}, 90_000);

it('reports retained lines with file, line and text', async () => {
  await withWorld(async world => {
    const input = await written(world);
    input.tests = { commit: world.context.base };
    const failure = await verdictOf(step(prove(world.context, input), 'trace').run({}));
    expect(failure).toMatchObject({ reason: 'Lines of the change remain', trace: { left: [{ file: 'src/a.mjs', line: 1, text: 'export const value = 2;' }] } });
    await noFolders(world);
  });
}, 90_000);

it('retains bounded Git comparison evidence when source cannot be traced', async () => {
  await withWorld(async world => {
    const input = await written(world);
    const trace = world.tools.traceOf;
    world.tools.traceOf = async options => ({ ...await trace(options), untraceable: ['src/a.mjs'],
      gitDiff: Array.from({ length: 25 }, (_, index) => ({ file: 'src/a.mjs', line: index + 1, text: 'difference', side: 'ours' as const })) });
    const failure = await verdictOf(step(prove(world.context, input), 'trace').run({}));
    expect(failure).toMatchObject({ reason: 'Some source could not be traced', trace: { untraceable: ['src/a.mjs'] } });
    const saved = failure.trace;
    if (saved === null || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Missing trace facts');
    expect(saved.gitDiff).toHaveLength(20);
  });
}, 90_000);

it('reports damaged tests and their actual failure evidence', async () => {
  await withWorld(async world => {
    const bad = await world.repo.commit('bad source', { 'src/a.mjs': "export const value = 'broken';\n" });
    const final = await world.tools.hub.compose({ base: bad, take: [{ from: world.context.change.parent, paths: ['test/a.mjs'] }], message: 'bad final', author: { name: 'Ripcord', email: 'ripcord@ripcord.invalid' } });
    const input = { rewrite: { commit: bad }, tests: { commit: final.commit } };
    const failure = await verdictOf(step(prove(world.context, input), 'suite').run({}));
    expect(failure).toMatchObject({ reason: 'Witness is damaged', witness: { damage: [expect.objectContaining({ file: 'test/a.mjs', age: 'older' })] } });
    await noFolders(world);
  });
}, 90_000);

it.each(['objection', 'unproven_objection'] as const)('handles inspector %s with evidence', async verdict => {
  await withWorld(async world => {
    world.state.inspection = { verdict, sawWholeDiff: true, traceId: 'trace', file: 'src/a.mjs', line: 1, failingCase: 'lost work', text: 'location missing' };
    const steps = prove(world.context, await written(world));
    if (verdict === 'objection') {
      expect(await verdictOf(step(steps, 'inspect').run({ trace: null, suite: null }))).toMatchObject({ reason: 'Inspector objection', inspection: { verdict } });
    } else expect(await step(steps, 'inspect').run({ trace: null, suite: null })).toMatchObject({ verdict });
    await noFolders(world);
  });
}, 90_000);

it('allows silent suites for the outcome decision', async () => {
  await withWorld(async world => {
    const input = { rewrite: { commit: world.context.base }, tests: { commit: world.context.base } };
    expect(await step(prove(world.context, input), 'suite').run({})).toMatchObject({ verdict: 'silent', noticedCount: 0, same: 2 });
  });
}, 90_000);

it('names the later commit whose test is tangled', async () => {
  await withWorld(async world => {
    const base = world.context.base;
    const failure = await verdictOf(step(prove(world.context, await written(world)), 'suite').run({}));
    expect(failure).toMatchObject({ reason: 'Witness is tangled', witness: { damage: [expect.objectContaining({ file: 'test/later.mjs', age: 'later', commit: base, title: 'Later feature' })] } });
    await noFolders(world);
  }, repo => repo.commit('Later feature', { 'test/later.mjs': testBase + noticingTest.replace('notices feature', 'later requirement') }));
}, 90_000);

it('closes witness folders when execution is unclear', async () => {
  await withWorld(async world => {
    const bad = await world.repo.commit('exits early', { 'src/a.mjs': 'export const value = 1;\nprocess.exit(0);\n' });
    const input = { rewrite: { commit: bad }, tests: { commit: bad } };
    expect(await verdictOf(step(prove(world.context, input), 'suite').run({}))).toMatchObject({ reason: 'Witness is unclear' });
    await noFolders(world);
  });
}, 90_000);

it('does not turn an analysis outage into an attempt verdict', async () => {
  await withWorld(async world => {
    world.tools.sonar.waitForPullRequest = vi.fn().mockRejectedValue(new Unavailable('analysis pending', 9000));
    await expect(step(prove(world.context, await written(world)), 'sonar').run({ publish: { number: 12 } }))
      .rejects.toMatchObject({ retryAfterMs: 9000 });
    expect(world.tools.sonar.gate).not.toHaveBeenCalled();
  });
}, 90_000);

it.each(['ERROR', 'WARN', 'NONE'] as const)('never passes a %s quality gate', async status => {
  await withWorld(async world => {
    world.state.gate = { status, conditions: [{ level: 'ERROR', metric: 'coverage', op: 'LT', error: '80', actual: '20' }], newLines: 2 };
    world.state.issues = [{ key: 'bug', rule: 'rule', message: 'lost guard', file: 'src/a.mjs', line: 1, type: 'BUG', severity: 'MAJOR' }];
    const sonar = step(prove(world.context, await written(world)), 'sonar');
    const operation = sonar.run({ publish: { number: 12 } });
    if (status === 'NONE') await expect(operation).rejects.toBeInstanceOf(Unavailable);
    else expect(await verdictOf(operation)).toMatchObject({ reason: `SonarQube gate is ${status}`, gate: { issues: world.state.issues, gate: world.state.gate } });
    await noFolders(world);
  });
}, 90_000);
