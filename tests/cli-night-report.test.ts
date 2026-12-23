import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { headlineFacts, nightReporter, postReport } from '../src/cli/night-report.js';
import { unreportedShift } from '../src/cli/report-repair.js';
import { locations } from '../src/cli/paths.js';
import { collectFacts } from '../src/report/collect.js';
import { fullNight, makeCard } from './fixtures/report-night.js';
import { nightWorld } from './fixtures/night-world.js';
import { withDirectory } from './fixtures/repo.js';

it('tells the scribe only the checked count and hours rounded to one decimal', () => {
  const facts = { ...fullNight(), workedMinutes: 74,
    cards: [makeCard(1, 'ready'), makeCard(2, 'not_checked'), makeCard(3, 'gave_up')] };
  expect(headlineFacts(facts)).toMatchObject({ counts: { checked: 2, not_checked: 1 }, hours: 1.2 });
  expect(headlineFacts({ ...facts, workedMinutes: null })).toMatchObject({ hours: 0 });
});

it('stores one final headline and the trace file for deterministic model-free reports', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      world.advance(Date.now() - world.clock.now().getTime() - 1);
      const item = await world.addItem();
      const ledger = world.durable.ledger;
      const canary = ledger.addItem({ shift: 'night', name: 'canary', title: 'Canary', payload: null });
      await world.durable.runSteps({ item: canary.key, epoch: 'canary', steps: [{ id: 'gate', run: () => ({ result: 'rejected' }) }] });
      ledger.appendEvent({ shift: 'night', kind: 'program-start', level: 'INFO', message: 'Started', data: { traceFile: '.ripcord/traces/night-start.json' } });
      await world.durable.runSteps({ item: item.key, epoch: 'prove-1', steps: [{ id: 'inspect', run: () => ({ verdict: 'no_objection', sawWholeDiff: true, traceId: 'crew-trace-1' }) }] });
      let spend = 0;
      world.tools.crew.spentMicros = () => spend;
      world.tools.crew.spent = () => ({ microDollars: spend, unknownCalls: 0 });
      const scribe = vi.spyOn(world.tools.crew, 'writeHeadline').mockImplementation(() => {
        spend += 17;
        return Promise.resolve({ headline: 'Stored headline', sentence: 'Stored sentence.', source: 'scribe' });
      });
      const reporter = nightReporter(locations(root, {}), world.tools);
      await reporter(ledger.requireShift('night'));
      expect(scribe).not.toHaveBeenCalled();
      const openReport = await readFile(join(root, 'runs', 'MORNING_REPORT.md'), 'utf8');
      expect(openReport).toContain('; this night is still open');
      expect(openReport.match(/; this night is still open/gu)).toHaveLength(1);
      expect(openReport).not.toContain('night is still running');
      ledger.endShift('night');
      expect(unreportedShift({ ...locations(root, {}), state: root })).toBe('night');
      await reporter(ledger.requireShift('night'));
      const first = await readFile(join(root, 'runs', 'MORNING_REPORT.md'), 'utf8');
      expect(first).toContain('Stored headline');
      expect(first).toContain('Trace id: crew-trace-1; file: .ripcord/traces/night-start.json');
      await reporter(ledger.requireShift('night'));
      expect(scribe).toHaveBeenCalledOnce();
      expect(ledger.spentMicros('night')).toBe(17);
      expect(ledger.requireItem('night/headline').closed).not.toBeNull();
      expect(ledger.events(0, { shift: 'night', kind: 'final-report' })).toHaveLength(1);
      expect(unreportedShift({ ...locations(root, {}), state: root })).toBeNull();
      expect(ledger.events().filter(event => event.kind === 'headline')).toHaveLength(1);
      const collected = await collectFacts({ ledger, journal: world.durable.journal, evidence: world.tools.evidence,
        git: world.tools.hub.git, shift: 'night' });
      expect(collected.headline).toBe('Stored headline');
      expect(collected.traces).toEqual([{ id: 'crew-trace-1', file: '.ripcord/traces/night-start.json' }]);
      expect(await readFile(join(root, 'runs', 'morning-report.html'), 'utf8')).toContain('Stored headline');
    } finally { await world.close(); }
  });
});
it('saves the fallback if the scribe fails and never retries the model on resume', async () => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      await world.addItem();
      world.durable.ledger.endShift('night');
      const scribe = vi.spyOn(world.tools.crew, 'writeHeadline').mockRejectedValue(new Error('Offline'));
      const reporter = nightReporter(locations(root, {}), world.tools);
      await reporter(world.durable.ledger.requireShift('night'));
      await reporter(world.durable.ledger.requireShift('night'));
      expect(scribe).toHaveBeenCalledOnce();
      const headlines = world.durable.ledger.events().filter(event => event.kind === 'headline');
      expect(headlines).toHaveLength(1);
      expect(headlines[0]?.data).toMatchObject({ source: 'template', reason: 'The scribe did not finish; the plain headline is used.' });
    } finally { await world.close(); }
  });
});
it.each([true, false])('posts once with a bounded request and hides the URL on failure (ok: %s)', async ok => {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      await world.addItem();
      const fetcher = vi.fn<typeof fetch>(() => ok ? Promise.resolve(new Response(null, { status: 204 })) : Promise.reject(new Error('https://secret.example/private')));
      const facts = { ...fullNight(), shift: 'night' };
      const config = { reportWebhookUrl: 'https://secret.example/private' };
      await postReport(world.tools, config, { ...facts, ended: null }, 'report.md', fetcher);
      expect(fetcher).not.toHaveBeenCalled();
      await postReport(world.tools, config, facts, 'report.md', fetcher);
      await postReport(world.tools, config, facts, 'report.md', fetcher);
      expect(fetcher).toHaveBeenCalledOnce();
      const options = fetcher.mock.calls[0]?.[1];
      expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' } });
      expect(options?.signal).toBeInstanceOf(AbortSignal);
      const body: unknown = typeof options?.body === 'string' ? JSON.parse(options.body) : null;
      expect(body).toMatchObject({ counts: { ready: 2 }, reportPath: 'report.md' });
      expect(body).toHaveProperty('text', `${facts.headline}. ${facts.sentence}`);
      expect(JSON.stringify(world.durable.ledger.events())).not.toContain('secret.example');
      if (!ok) expect(await readFile(join(root, 'shift.log'), 'utf8')).not.toContain('secret.example');
    } finally { await world.close(); }
  });
});
