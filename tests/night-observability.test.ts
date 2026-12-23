import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { stepNames } from '../src/cli/presentation.js';
import { identifiedSteps } from '../src/cli/night-steps.js';
import { Unavailable } from '../src/durable/index.js';
import { statusLines } from '../src/cli/status.js';
import { CrewCallBudgetRefused } from '../src/durable/errors.js';
import { unfinishedReason, untouchedReason } from '../src/durable/untouched.js';
import { closeChange, fallbackClosure, finishPull, postpone, PullChanged, recordClosure } from '../src/pipeline/change.js';
import { closeAtEnd, closingWindow } from '../src/pipeline/finalize.js';
import { branchName } from '../src/pipeline/names.js';
import { decideOutcome } from '../src/pipeline/outcome.js';
import { runShift } from '../src/pipeline/shift.js';
import { contextFor, evidenceName, factsFor } from '../src/pipeline/state.js';
import { probeSteps, proveSteps, writeSteps } from '../src/pipeline/steps.js';
import { collectFacts } from '../src/report/collect.js';
import { confessions } from '../src/report/confessions.js';
import { plainText } from '../src/report/presentation.js';
import { summarize } from '../src/report/summarize.js';
import { restartFacts, workingMinutes } from '../src/report/collect-history.js';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { nightWorld } from './fixtures/night-world.js';
import { readyFacts } from './fixtures/pipeline-data.js';
import { withDirectory } from './fixtures/repo.js';

it.each(['fallback', 'end'] as const)('saves facts for a person merging a request during %s closure', async path => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const facts = { ...readyFacts(), change: context.change };
      const decision = decideOutcome(facts);
      const reason = 'Not checked: a person merged pull request #42 during the night.';
      if (path === 'fallback') await fallbackClosure(context, facts, decision, new PullChanged(reason));
      else {
        world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...facts.pull, state: 'MERGED', number: 42 });
        await closeAtEnd(context, facts, decision, closingWindow(world.tools));
      }
      expect(await world.tools.evidence.read(evidenceName(item.shift, item.name, 'facts'))).toMatchObject({ final: facts.final });
      const report = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(renderMarkdown(report)).not.toContain('Its evidence could not be read.');
      expect(world.durable.ledger.requireItem(item.key).reason).toBe(reason);
    } finally { await world.close(); }
  });
});

it('does not create a replacement request when retaining a draft races with a person closing it', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const facts = { ...readyFacts(), change: context.change };
      if (!facts.pull || !facts.final) throw new Error('Missing fixture pull');
      const pull = { ...facts.pull, headRefOid: facts.final, headRefName: branchName(context.change.commit), isDraft: false };
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue([pull]);
      const create = vi.fn();
      world.tools.github.ensurePullRequest = async options => {
        await options.beforeCreate?.();
        create();
        return pull;
      };
      const result = await closeChange(context, facts, { outcome: 'unwitnessed', sentence: 'No test notices.', blockedBy: [] });
      expect(result.decision).toMatchObject({ outcome: 'not_checked', sentence: `Not checked: a person closed pull request #${String(pull.number)} during the night.` });
      expect(world.durable.ledger.events(0, { kind: 'crashed' })).toHaveLength(0);
      expect(create).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
});

it.each([
  ['MERGED', 'missing'], ['CLOSED', 'missing'], ['MERGED', 'creation race'], ['CLOSED', 'creation race'],
  ['MERGED', 'no final'], ['CLOSED', 'no final'],
] as const)('reports a person leaving a retained request %s without creating a replacement: %s', async (state, phase) => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const facts = { ...readyFacts(), change: context.change };
      if (!facts.pull || !facts.final) throw new Error('Missing fixture pull');
      const pull = { ...facts.pull, headRefName: branchName(context.change.commit), headRefOid: facts.final, isDraft: false };
      if (phase === 'no final') facts.final = null;
      const race = phase === 'creation race';
      world.tools.github.openPullRequests = vi.fn().mockResolvedValue(race ? [pull] : []);
      world.tools.github.pullRequest = vi.fn().mockResolvedValue({ ...pull, state });
      const close = vi.spyOn(world.tools.github, 'closePullRequest');
      const reopen = vi.spyOn(world.tools.github, 'reopenPullRequest');
      const create = vi.fn();
      world.tools.github.ensurePullRequest = vi.fn<typeof world.tools.github.ensurePullRequest>(async options => {
        await options.beforeCreate?.();
        create();
        return pull;
      });
      const decision = { outcome: state === 'MERGED' ? 'unwitnessed' as const : 'brings_back' as const, sentence: 'Keep the draft.', blockedBy: [] };
      const operation = finishPull(context, decision, facts);
      if (decision.outcome === 'brings_back') {
        await expect(operation).resolves.toEqual({ ...decision, sentence: `Keep the draft. A person closed pull request #${String(pull.number)} during the night.` });
      } else {
        await expect(operation).rejects.toBeInstanceOf(PullChanged);
        await expect(operation).rejects.toThrow(`Not checked: a person merged pull request #${String(pull.number)} during the night.`);
      }
      expect(world.tools.github.pullRequest).toHaveBeenCalledExactlyOnceWith(pull.number);
      expect(world.tools.github.ensurePullRequest).toHaveBeenCalledTimes(race ? 1 : 0);
      expect(close).not.toHaveBeenCalled();
      expect(reopen).not.toHaveBeenCalled();
      expect(create).not.toHaveBeenCalled();
    } finally { await world.close(); }
  });
});

it('counts an unfinished probe witness as a turn, and names every change pipeline step', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const controller = new AbortController();
      await expect(world.durable.runSteps({ item: item.key, epoch: 'probe', signal: controller.signal,
        steps: [{ id: 'witness', run: () => { controller.abort(); return null; } }] })).rejects.toThrow();
      const context = await contextFor(item, world.tools);
      const facts = await factsFor(context, 'rejected');
      expect(facts.started).toBe(true);
      expect(decideOutcome({ ...facts, ended: true }).sentence).toBe(unfinishedReason);
      const steps = [...probeSteps(context), ...writeSteps({ ...context, attempt: 1, feedback: undefined }, 1), ...proveSteps(context, 1, { tests: { commit: context.base }, rewrite: { commit: context.base } })];
      for (const step of steps) expect(stepNames[step.id], step.id).toBeTruthy();
      expect(stepNames.witness).toBe("testing Git's own rollback");
    } finally { await world.close(); }
  });
});

it('ends a cap-refused question without spending a start or leaving interrupted work', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      await expect(world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: [{ id: 'plan', run: () => {
        world.advance(60_000);
        throw new CrewCallBudgetRefused(1);
      } }] })).rejects.toThrow(CrewCallBudgetRefused);
      world.durable.ledger.appendEvent({ shift: item.shift, kind: 'resumed', level: 'INFO', message: 'Resumed.' });
      const events = world.durable.ledger.events();
      expect(events.filter(event => event.kind === 'crew-call-refused')).toHaveLength(1);
      expect(world.durable.ledger.startsOf(item.key, 'write-1', 'plan')).toBe(0);
      expect(restartFacts(events)[0]?.interrupted).toEqual([]);
      expect(workingMinutes(events)).toBe(1);
    } finally { await world.close(); }
  });
});

it.each([false, true])('records resume before program start after the deadline, including final reporting: %s', ended => {
  return withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'started', level: 'INFO',
        message: 'Started.', data: { epoch: 'probe', step: 'witness' } });
      world.advance(10 * 60_000);
      world.durable.ledger.appendEvent({ shift: item.shift, kind: 'stopped-by-hand', level: 'INFO', message: 'Stopped by hand.' });
      if (ended) world.durable.ledger.endShift(item.shift);
      const previous = world.durable.ledger.events().at(-1);
      world.advance(6 * 3_600_000);
      await runShift({ ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: item.shift, releaseLock: false,
        onShift: () => {
          world.durable.ledger.appendEvent({ shift: item.shift, kind: 'program-start', level: 'INFO', message: 'Program started.' });
        } });
      const events = world.durable.ledger.events();
      expect(events.findIndex(event => event.kind === 'resumed')).toBeLessThan(events.findIndex(event => event.kind === 'program-start'));
      expect(restartFacts(events)[0]).toMatchObject({ downMinutes: 360,
        ...(previous?.kind === 'stopped-by-hand' ? { stoppedByHand: true } : {}) });
      expect(workingMinutes(events)).toBe(10);
    } finally { await world.close(); }
  });
});

it('counts a failed overload operation once and never gives internal work imaginary waiting changes', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      for (const kind of ['step-result', 'unavailable', 'postponed', 'item-error', 'repeated-error']) {
        world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind, level: kind === 'unavailable' ? 'INFO' : 'WARN',
          message: 'The model server is overloaded.', data: { step: 'rewrite', epoch: 'write-1' } });
      }
      const collect = () => collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: item.shift });
      const facts = await collect();
      expect(facts.confessions.filter(entry => /overload/u.test(entry.text))).toHaveLength(1);
      world.durable.ledger.appendEvent({ shift: item.shift, kind: 'survey-warning', level: 'WARN', message: 'The model server is overloaded.' });
      const headline = world.durable.ledger.addItem({ shift: item.shift, name: 'headline', title: 'Final headline', payload: null });
      world.durable.ledger.appendEvent({ shift: item.shift, item: headline.key,
        kind: 'headline-fallback', level: 'WARN', message: 'The model server is overloaded.' });
      const all = await collect();
      for (const render of [renderMarkdown, renderHtml]) {
        expect(render(all)).toContain('The model server was overloaded 3 times');
        expect(render(all)).not.toContain('the others waited');
        const internalOnly = { ...all, confessions: all.confessions.filter(entry => entry.item !== item.key) };
        const text = render(internalOnly);
        expect(text).toContain('The model server was overloaded 2 times');
        expect(text).not.toContain('Those changes waited');
        expect(text).not.toContain('the others waited');
      }
    } finally { await world.close(); }
  });
});

it('counts the CLI and durable overload reports once, including closure while the change waits', async () => {
  await withDirectory(async root => {
    const message = 'The model server is overloaded';
    const world = await nightWorld(root, { onStep: (_name, step) => { if (step === 'rewrite') throw new Unavailable(message); } });
    try {
      const item = await world.addItem();
      const context = await contextFor(item, world.tools);
      const result = await world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: identifiedSteps(world.steps).writeSteps({ ...context, attempt: 1, feedback: undefined }, 1) });
      expect(result.status).toBe('unavailable');
      expect(world.durable.ledger.events(0, { item: item.key, kind: 'unavailable' }).map(event => event.level)).toEqual(['WARN', 'INFO']);
      const waiting = await postpone(context, message);
      const collect = () => collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: item.shift });
      const before = await collect();
      const final = { ...waiting.facts, ended: true };
      await closeAtEnd(context, final, decideOutcome(final), closingWindow(world.tools));
      const after = await collect();
      for (const kind of ['closed', 'outcome']) expect(world.durable.ledger.events(0, { item: item.key, kind })[0]?.message).toContain(message);
      for (const facts of [before, after]) {
        expect(facts.confessions.filter(entry => /overload/u.test(entry.text))).toHaveLength(1);
        for (const render of [renderMarkdown, renderHtml]) {
          const text = render(facts);
          expect(text).toContain('The model server was overloaded once');
          expect(text.match(/The model server was overloaded/gu)).toHaveLength(1);
          expect(text).not.toContain('were tried again');
        }
      }
    } finally { await world.close(); }
  });
});

it.each(['INFO', 'WARN', 'ERROR'] as const)('does not deny a %s step crash when there was no restart', async level => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const collect = () => collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: item.shift });
      const before = await collect();
      expect(confessions(before, summarize(before)).empty.map(value => plainText(value)).join(' ')).toContain('crashes');
      world.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'crashed', level,
        message: 'write-1/rewrite crashed', data: { epoch: 'write-1', step: 'rewrite' } });
      const facts = await collect();
      expect(facts.restarts).toEqual([]);
      expect(facts.crashes).toEqual({ steps: 1, recovered: 0 });
      expect(confessions(facts, summarize(facts)).empty.map(value => plainText(value)).join(' ')).not.toContain('crashes');
      for (const render of [renderMarkdown, renderHtml]) expect(render(facts)).toContain('1 step crashed; no successful retry was recorded.');
    } finally { await world.close(); }
  });
});

it('groups steps that crashed and succeeded after retries, without claiming that no crash happened', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const calls = new Map<string, number>();
      await world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: ['rewrite', 'tests'].map(id => ({ id, run: () => {
        const count = (calls.get(id) ?? 0) + 1; calls.set(id, count);
        if (count <= (id === 'rewrite' ? 2 : 1)) throw new Error('Transient step failure');
        return null;
      } })) });
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: item.shift });
      expect(world.durable.ledger.events(0, { kind: 'crashed' }).map(event => event.level)).toEqual(['INFO', 'INFO', 'INFO']);
      expect(facts.crashes).toEqual({ steps: 2, recovered: 2 });
      expect(facts.restarts).toEqual([]);
      expect(confessions(facts, summarize(facts)).empty.map(value => plainText(value)).join(' ')).not.toContain('crashes');
      for (const render of [renderMarkdown, renderHtml]) {
        const text = render(facts);
        expect(text.match(/2 steps crashed, were run again and succeeded\./gu)).toHaveLength(1);
        expect(text).not.toContain('Transient step failure');
      }
    } finally { await world.close(); }
  });
});

it.each([false, true])('recovers one whole untouched summary after partial closure or a missing final summary: %s', ended => {
  return withDirectory(async root => {
    const world = await nightWorld(root, { scenarios: ['ready', 'ready', 'ready'] });
    try {
      for (let index = 0; index < 3; index++) {
        const item = await world.addItem('night', index);
        if (!ended && index === 2) continue;
        const context = await contextFor(item, world.tools);
        recordClosure(context, await factsFor(context, 'rejected'), { outcome: 'not_checked', sentence: untouchedReason, blockedBy: [] });
      }
      if (ended) world.durable.ledger.endShift('night');
      world.advance(7 * 3_600_000);
      const options = { ...world.tools, tools: world.tools, steps: world.steps, resumeShiftId: 'night', releaseLock: false };
      await runShift(options);
      await runShift(options);
      const events = world.durable.ledger.events(0, { shift: 'night', kind: 'untouched-summary' });
      expect(events).toHaveLength(1);
      expect(events[0]?.data).toMatchObject({ count: 3 });
      const log = await readFile(join(root, 'shift.log'), 'utf8');
      expect(log.match(/3 changes: the night ended before their turn/gu)).toHaveLength(1);
      expect(statusLines(world.durable.ledger, world.durable.ledger.requireShift('night')).join('\n')
        .match(/3 changes: the night ended before their turn/gu)).toHaveLength(1);
    } finally { await world.close(); }
  });
});
