import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { undoCard, type UndoServices } from '../src/cli/undo.js';
import { collectFacts } from '../src/report/collect.js';
import { commandTarget } from '../src/report/names.js';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import { closingEpoch, evidenceName } from '../src/pipeline/names.js';
import { factsFor, json } from '../src/pipeline/state.js';
import { waitForAnalysis, reanalysisCount } from '../src/pipeline/sonar-analysis.js';
import { finalCommit, readyFacts, rewriteResult } from './fixtures/pipeline-data.js';
import { nightWorld } from './fixtures/night-world.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

function undoServices(base: string) {
  return {
    advisoryHistory: () => ({ ids: [], unchecked: [], started: '2030-01-01T00:00:00Z' }),
    publishedAdvisories: () => Promise.resolve([]),
    pull: vi.fn(() => Promise.resolve({ state: 'OPEN', headRefOid: finalCommit, baseRefName: 'main' })),
    gate: vi.fn(() => Promise.resolve('OK')), main: vi.fn(() => Promise.resolve(base)),
    checkMerge: vi.fn(), ready: vi.fn(), merge: vi.fn(() => Promise.resolve('f'.repeat(40))),
    mergeCommit: vi.fn(), firstParent: vi.fn(() => Promise.resolve(base)), testedMain: vi.fn(), recordMerge: vi.fn() } satisfies UndoServices;
}

it.each(['missing', 'invalid', 'missing with step'] as const)('reports survey evidence only when expected or unreadable: %s', async kind => {
  await withDirectory(async root => {
    const world = await nightWorld(root, { scenarios: ['not_checked'] });
    try {
      const item = await world.addItem();
      const reason = 'Not checked: this undo changes installed packages.';
      if (kind === 'missing with step') {
        await world.durable.runSteps({ item: item.key, epoch: 'probe', steps: [
          { id: 'revert', run: () => json(readyFacts().undo) },
        ] });
      } else {
        expect(await world.durable.journal.list({ taskId: item.key })).toEqual([]);
      }
      if (kind === 'invalid') {
        const path = evidenceName(item.shift, item.name, 'facts');
        await world.tools.evidence.write(path, {});
        await writeFile(join(root, 'evidence', path), '{');
      }
      world.durable.ledger.closeItem(item.key, 'not_checked', reason);
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      expect(facts.cards[0]?.sentence).toBe(reason + (kind === 'missing' ? '' : ' Its evidence could not be read.'));
    } finally { await world.close(); }
  });
});

it.each(['recovered', 'missing final', 'missing pull', 'missing both'] as const)('uses journal facts after losing the closing evidence: %s', async kind => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem(), stored = readyFacts();
      const hasFinal = kind !== 'missing final' && kind !== 'missing both';
      const hasPull = kind !== 'missing pull' && kind !== 'missing both';
      await world.durable.runSteps({ item: item.key, epoch: 'write-1', steps: [
        { id: 'rewrite', run: () => json(rewriteResult()) },
        ...(hasFinal ? [{ id: 'tests', run: () => ({ commit: finalCommit }) }] : []),
      ] });
      await world.durable.runSteps({ item: item.key, epoch: 'prove-1', steps: [
        { id: 'suite', run: () => json(stored.witness) },
        ...(hasPull ? [{ id: 'publish', run: () => json(stored.pull) }] : []),
        { id: 'sonar', run: () => json(stored.gate) },
      ] });
      const path = evidenceName(item.shift, item.name, 'facts');
      await world.durable.runSteps({ item: item.key, epoch: closingEpoch('ready'), steps: [
        { id: 'facts', run: async () => ({ path: await world.tools.evidence.write(path, json({ ...stored, change: world.changes[0] })) }) },
      ] });
      world.durable.ledger.closeItem(item.key, 'ready', 'Tested rollback.');
      await rm(join(root, 'evidence', path));
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      facts.canary = { result: 'rejected', pull: null, conditions: [] };
      const card = facts.cards[0];
      if (!card) throw new Error('Missing card');
      expect(card).toMatchObject({ outcome: 'ready', final: hasFinal ? finalCommit : null,
        pull: hasPull ? { number: stored.pull?.number } : null, suite: stored.witness?.suite, sonar: { gate: 'OK' } });
      expect(card.sentence).toContain('Its evidence could not be read.');
      const services = undoServices(card.base), io = terminal();
      const undo = undoCard(card, card.base, 'main', true, services, io.output, facts.canary.result, { ...facts, pendingCards: facts.pendingCards ?? [] });
      if (kind === 'recovered') {
        await undo;
        expect(services.merge).toHaveBeenCalledOnce();
      } else {
        await expect(undo).rejects.toThrow('no verified final commit or pull request');
        expect(services.pull).not.toHaveBeenCalled();
      }
      for (const text of [renderCard(card, facts), renderHtml(facts), renderMarkdown(facts)]) {
        expect(text).toContain('evidence could not be read');
        if (kind === 'recovered') expect(text).toContain('npx ripcord undo ' + commandTarget(card, facts));
        else {
          expect(text).not.toContain('npx ripcord undo ' + commandTarget(card, facts));
          expect(text).toContain('stored final commit or pull request is missing');
        }
      }
    } finally { await world.close(); }
  });
});

it('counts completed reanalyses in stored and collected facts, but limits their intentions', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem(), shift = world.durable.ledger.requireShift('night');
      const change = world.changes[0];
      if (!change) throw new Error('Missing change');
      const scope = 'test';
      for (let index = 0; index < 2; index++) world.durable.ledger.appendEvent({ shift: 'night', item: item.key,
        kind: 'sonar-reanalysis-start', level: 'INFO', message: 'Requested', data: { scope } });
      const stored = await factsFor({ tools: world.tools, item, shift, change }, 'rejected');
      expect(stored.sonarReanalyses).toBe(0);
      expect(reanalysisCount(world.tools, item.key, scope)).toBe(2);
      world.tools.github.reopenPullRequest = vi.fn().mockResolvedValue(readyFacts().pull);
      expect(await waitForAnalysis({ tools: world.tools, shift: 'night', item: item.key, scope,
        number: 42, commit: finalCommit, label: 'Test' })).toBe(0);
      world.durable.ledger.appendEvent({ shift: 'night', item: item.key,
        kind: 'sonar-reanalysis', level: 'INFO', message: 'Completed', data: { scope } });
      expect((await factsFor({ tools: world.tools, item, shift, change }, 'rejected')).sonarReanalyses).toBe(1);
      const facts = await collectFacts({ ...world.durable, evidence: world.tools.evidence, git: world.tools.hub.git, shift: 'night' });
      const card = facts.pendingCards?.[0];
      expect(card?.sonarReanalyses).toBe(1);
      if (!card) throw new Error('Missing pending card');
      expect(renderCard(card, facts)).toContain('SonarQube was asked again once.');
      expect(renderCard(card, facts)).not.toContain('asked again twice');
    } finally { await world.close(); }
  });
});
