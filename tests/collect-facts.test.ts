import { expect, it, vi } from 'vitest';
import { collectFacts } from '../src/report/collect.js';
import { summarize } from '../src/report/summarize.js';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { json } from '../src/pipeline/state.js';
import { undoChange } from '../src/pipeline/change.js';
import { Verdict, Unavailable } from '../src/durable/index.js';
import { withWorld } from './fixtures/pipeline-world.js';
import { nightWorld } from './fixtures/night-world.js';
import { withDirectory } from './fixtures/repo.js';
import { finalCommit } from './fixtures/pipeline-data.js';
import { GitError } from '../src/git/git.js';
import { readFacts } from '../src/cli/read.js';
import { locations } from '../src/cli/paths.js';
import { runCli } from '../src/cli/commands.js';
import { terminal, withStored } from './fixtures/cli-world.js';
import { vitalSigns } from '../src/report/document.js';
import { plainText } from '../src/report/presentation.js';

it('keeps a card with an unknown final commit in both reports and offline commands', async () => {
  await withStored(async ({ repo, env, name }) => {
    await expect(repo.hub.git.resolveCommit(finalCommit)).rejects.toBeInstanceOf(GitError);
    const facts = await readFacts(locations(repo.root, env));
    expect(facts.cards[0]).toMatchObject({ name, final: finalCommit, kept: [] });
    for (const report of [renderMarkdown(facts), renderHtml(facts)]) expect(report).toContain(name);
    const io = terminal();
    for (const args of [['show', name], ['find', './src/a.mjs:1'], ['report']]) {
      expect(await runCli(args, { cwd: repo.root, env, terminal: io.output })).toBe(0);
    }
  });
}, 90_000);

it.each(['diff', 'show'])('omits optional %s facts on Git failure but propagates aborts and other errors', async command => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const change = world.changes[0];
      if (!change) throw new Error('Missing change');
      world.durable.ledger.updateItem(item.key, { payload: json({ ...item.payload as object,
        change: { ...change, files: { ...change.files, other: ['README.md'] } } }) });
      await world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: [{ id: 'tests', run: () => ({ commit: finalCommit }) }] });
      const run = vi.spyOn(world.tools.hub.git, 'run');
      const collect = () => collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      const failure = new GitError(command, 'fatal: bad object', 128);
      run.mockImplementation(args => args[0] === command ? Promise.reject(failure) : Promise.resolve(''));
      const facts = await collect();
      expect(facts.pendingCards?.[0]?.kept).toEqual(command === 'diff' ? [] : ['README.md']);
      expect(facts.baseTitle).toBe('');
      const base = vitalSigns(facts, summarize(facts)).find(row => row.label === 'Base');
      expect(base && plainText(base.value)).toBe(facts.base.slice(0, 10));
      for (const error of [new GitError(command, 'stopped', null, { aborted: true }), new Error('Unexpected failure'), new DOMException('Stopped', 'AbortError')]) {
        run.mockImplementation(args => args[0] === command ? Promise.reject(error) : Promise.resolve(''));
        await expect(collect()).rejects.toBe(error);
      }
    } finally { await world.close(); }
  });
});

it('redacts secrets in the base title before either report sees them', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      await world.addItem();
      const secret = 'ghp_' + 'x'.repeat(30);
      vi.spyOn(world.tools.hub.git, 'run').mockResolvedValue('Base title ' + secret);
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(facts.baseTitle).toBe('Base title [redacted]');
      for (const report of [renderHtml(facts), renderMarkdown(facts)]) expect(report).not.toContain(secret);
    } finally { await world.close(); }
  });
});

it('collects a finished real pipeline change with exactly the ledger outcomes and spend', async () => {
  await withWorld(async world => {
    const { tools, context } = world;
    const canary = tools.durable.ledger.addItem({ shift: context.shift.id, name: 'canary', title: 'SonarQube canary', payload: null });
    await tools.durable.runSteps({ item: canary.key, epoch: 'canary', steps: [{ id: 'gate', run: () => ({ result: 'rejected', gate: { status: 'ERROR', conditions: [], newLines: 1 } }) }] });
    const baseline = await tools.evidence.write('shift-1/survey/baseline.json', context.baseline);
    tools.durable.ledger.updateItem(context.item.key, { payload: json({ change: context.change, base: context.base, baseline }) });
    const item = tools.durable.ledger.requireItem(context.item.key);
    const result = await undoChange({ item, tools, canary: 'rejected' });
    expect(result.decision?.outcome).toBe('ready');
    for (const reservation of ['cut-off-a', 'cut-off-b', 'cut-off-a']) tools.durable.ledger.appendEvent({
      shift: context.shift.id, item: item.key, kind: 'cost-unknown', level: 'WARN', message: 'Cost not known.', data: { reservation },
    });
    tools.durable.ledger.endShift(context.shift.id);
    const facts = await collectFacts({ ledger: tools.durable.ledger, journal: tools.durable.journal,
      evidence: tools.evidence, git: tools.hub.git, shift: context.shift.id,
      program: { version: '0.1.0', commit: 'a'.repeat(40) } });
    expect(facts.spend.unknownCalls).toBe(2);
    for (const render of [renderHtml, renderMarkdown]) {
      const output = render(facts);
      expect(output).toContain('2 runs reported no cost and count with an upper estimate each.');
      expect(output).toContain('2 calls had no known price and count with an upper estimate each');
    }
    expect(facts.ended).not.toBeNull();
    expect(facts.canary.result).toBe('rejected');
    expect(facts.cards).toHaveLength(tools.durable.ledger.items(context.shift.id).filter(item => item.name.startsWith('c-')).length);
    expect(facts.cards[0]).toMatchObject({ outcome: 'ready', final: result.facts.final, sonar: { gate: 'OK' } });
    expect(summarize(facts).outcomes.ready).toBe(1);
    expect(facts.spend.tirionMicros + facts.spend.omegaMicros).toBe(tools.durable.ledger.spentMicros(context.shift.id));
    expect(facts.program).toEqual({ version: 'unknown', commit: null });
    expect(facts.versions).toEqual({ Node: 'unknown', Ripcord: 'unknown',
      '@future-agi/omega-core': 'unknown', '@future-agi/omega-sdk': 'unknown' });
  });
}, 90_000);
it.each([undefined, '1.2.3-recorded'])('uses recorded start versions and commit, including Ripcord %s, rather than the reporting process', async ripcord => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      await world.addItem();
      world.durable.ledger.appendEvent({ shift: 'night', kind: 'program-start', level: 'INFO', message: 'Started',
        data: { versions: { ...(ripcord === undefined ? {} : { ripcord }), node: '22.18.0-recorded', commit: 'b'.repeat(40),
          omega: { '@future-agi/omega-core': 'old-core', '@future-agi/omega-sdk': 'old-sdk' } } } });
      world.durable.ledger.endShift('night');
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git,
        shift: 'night', program: { version: 'today', commit: 'c'.repeat(40) } });
      expect(facts.program).toEqual({ version: ripcord ?? 'unknown', commit: 'b'.repeat(40) });
      expect(facts.versions).toEqual({ Node: '22.18.0-recorded', Ripcord: ripcord ?? 'unknown',
        '@future-agi/omega-core': 'old-core', '@future-agi/omega-sdk': 'old-sdk' });
      for (const report of [renderHtml(facts), renderMarkdown(facts)]) {
        expect(report).toContain('22.18.0-recorded');
        expect(report).toContain('old-core');
        expect(report).not.toContain('today');
      }
    } finally { await world.close(); }
  });
});

it('collects journal outage intervals and a restart into both report formats', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const ledger = world.durable.ledger;
      const record = (kind: string, data: { epoch?: string; step?: string; service?: string; tirionVersion?: string }) =>
        ledger.appendEvent({ shift: 'night', item: item.key, level: 'INFO', kind, message: kind, data });
      record('program-start', { tirionVersion: 'recorded-2.3.4' });
      record('started', { epoch: 'write-1', step: 'rewrite' });
      world.advance(60_000);
      record('unavailable', { epoch: 'write-1', step: 'rewrite', service: 'Models' });
      world.advance(120_000);
      record('finished', { epoch: 'write-1', step: 'rewrite' });
      world.advance(60_000);
      record('heartbeat', {});
      world.advance(120_000);
      record('resumed', {});
      world.advance(60_000);
      record('unavailable', { epoch: 'prove-1', step: 'sonar', service: 'SonarQube' });
      world.advance(60_000);
      ledger.closeItem(item.key, 'not_checked', 'SonarQube did not return.');
      world.advance(120_000);
      ledger.endShift('night');
      const facts = await collectFacts({ ledger, journal: world.durable.journal,
        evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(facts.outages).toEqual([
        { service: 'Models', minutes: 2, from: '2030-01-01T00:01:00.000Z', to: '2030-01-01T00:03:00.000Z' },
        { service: 'SonarQube', minutes: null, from: '2030-01-01T00:07:00.000Z' },
      ]);
      expect(facts.restarts).toEqual([{ at: '2030-01-01T00:06:00.000Z', downMinutes: 2, interrupted: [], kept: 1 }]);
      expect(facts.versions?.Tirion).toBe('recorded-2.3.4');
      for (const output of [renderMarkdown(facts), renderHtml(facts)]) {
        expect(output).toContain('The model server was not reachable for 2 min, 00:01 to 00:03.');
        expect(output).toContain('SonarQube was not reachable, length not known, 00:07; end not recorded.');
        expect(output).toContain('last sign of life 00:04, back at 00:06 (2 min later)');
        expect(output).not.toContain('unknown min');
        expect(output).not.toContain('back after 0');
      }
      expect(renderHtml(facts).match(/<rect class="outage"/gu)).toHaveLength(1);
    } finally { await world.close(); }
  });
});
it('preserves all scope, failed attempts and gates after an interrupted later attempt', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root, { scenarios: ['ready', 'ready'] });
    try {
      const item = await world.addItem();
      await world.addItem('night', 1);
      await world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: [{ id: 'tests', run: () => ({ commit: finalCommit }) }] });
      await world.durable.runSteps({ item: item.key, epoch: 'prove-1', steps: [{ id: 'sonar', run: () => {
        throw new Verdict({ reason: 'Gate rejected the first attempt', commit: finalCommit, gate: { status: 'ERROR', conditions: [], newLines: 1 }, issues: [], evidence: 'night/change/gate.json' });
      } }] });
      await world.durable.runSteps({ item: item.key, epoch: 'write-2', steps: [{ id: 'rewrite', run: () => { throw new Unavailable('Service down'); } }] });
      world.durable.ledger.postpone(item.key, new Date(Date.now() + 1000), 'Service down');
      const facts = await collectFacts({ ledger: world.durable.ledger, journal: world.durable.journal,
        evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(facts.ended).toBeNull();
      expect(facts.scope.taken).toBe(2);
      expect(facts.pendingCards).toHaveLength(2);
      expect(facts.gateErrors).toBe(1);
      expect(facts.pendingCards?.[0]?.attempts).toMatchObject([
        { number: 1, result: 'failed', step: 'sonar', why: 'failed SonarQube' },
        { number: 2, result: 'stopped', step: 'rewrite', why: 'Service down' },
      ]);
      expect(facts.pendingCards?.every(card => card.sonar === null)).toBe(true);
      expect(facts.workedMinutes).toBeNull();
    } finally { await world.close(); }
  });
}, 90_000);
