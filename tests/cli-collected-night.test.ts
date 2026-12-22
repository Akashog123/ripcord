import { writeFile } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import { runCli } from '../src/cli/commands.js';
import { readFacts } from '../src/cli/read.js';
import { Unavailable, type DurableEvent } from '../src/durable/index.js';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { changed, testText } from './fixtures/joined-services.js';
import { terminal } from './fixtures/cli-world.js';
import { withCollectedNight, type CollectedNight } from './fixtures/collected-night.js';

async function status(night: CollectedNight): Promise<string> {
  const io = terminal();
  expect(await runCli(['status'], { cwd: night.repo.root,
    env: { TARGET_REPO_PATH: night.config.targetRepoPath, PATH: '' }, terminal: io.output })).toBe(0);
  expect(io.lines.length).toBeLessThanOrEqual(25);
  expect(io.lines.every(line => line.length <= 100)).toBe(true);
  return io.lines.join('\n');
}
function data(event: DurableEvent): Record<string, unknown> {
  return event.data !== null && typeof event.data === 'object' && !Array.isArray(event.data) ? event.data : {};
}
function busyMilliseconds(events: DurableEvent[]): number {
  const active = new Set<string>();
  let elapsed = 0, previous = Date.parse(events[0]?.time ?? '');
  for (const event of events) {
    const now = Date.parse(event.time);
    if (active.size) elapsed += now - previous;
    previous = now;
    const fields = data(event), key = JSON.stringify([event.item, fields.epoch, fields.step]);
    if (event.kind === 'started') active.add(key);
    if (['finished', 'verdict', 'unavailable', 'crashed', 'poisoned', 'adopted'].includes(event.kind)) active.delete(key);
  }
  expect(active.size).toBe(0);
  return elapsed;
}
function overlap(night: CollectedNight): void {
  const rewrite = night.tools.tirion, ready = Promise.withResolvers<undefined>(), inspected = Promise.withResolvers<undefined>();
  let arrivals = 0;
  night.tools.tirion = async options => {
    if (arrivals < 2) {
      const arrival = ++arrivals;
      if (arrival === 2) ready.resolve(undefined);
      await ready.promise;
      if (arrival === 1) {
        try {
          const live = await status(night);
          expect(live).toContain('running since');
          expect(live).toContain('Tirion writes the rollback, attempt 1');
          const running = await readFacts(night.paths);
          expect(running.ended).toBeNull();
          expect(running.pendingCards).toHaveLength(2);
        } finally { inspected.resolve(undefined); }
      }
      await inspected.promise;
    }
    return rewrite(options);
  };
}

it('collects stored repo, offset, concurrent work, idle time, spans, confessions and per-change bases from a whole night', async () => {
  await withCollectedNight(async night => {
    const firstBase = night.repo.head;
    let laterBase: string | undefined;
    night.hooks.sleep = async () => {
      if (laterBase !== undefined) return;
      night.tools.durable.ledger.appendEvent({ shift: 'collected', level: 'WARN', kind: 'service-down', message: 'The service was away for a moment.' });
      laterBase = await night.repo.commit('late', { 'src/late.mjs': changed, 'test/late.mjs': testText('late', true) });
    };
    overlap(night);
    const offset = vi.spyOn(Date.prototype, 'getTimezoneOffset').mockReturnValue(-330);
    const result = await night.run().finally(() => { offset.mockRestore(); });
    expect(result.stopped).toBe('time');
    expect(result.items).toHaveLength(3);
    expect(result.items.every(item => item.outcome === 'ready')).toBe(true);
    await writeFile(night.paths.target, JSON.stringify({ repo: 'different/repository' }));
    const facts = await readFacts(night.paths);
    const events = night.tools.durable.ledger.events().filter(event => event.shift === result.shift.id);
    expect(facts.repo).toBe(night.target.repo);
    expect(facts.utcOffsetMinutes).toBe(330);
    expect(events.filter(event => event.kind === 'shift-started')).toHaveLength(1);
    expect(facts.workedMinutes).toBe(busyMilliseconds(events) / 60_000);
    expect(facts.workedMinutes).toBeGreaterThan(0);
    const steps = events.filter(event => event.kind === 'step-result');
    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      const fields = data(step);
      expect(Object.keys(fields).sort((a, b) => a.localeCompare(b))).toEqual(['attempt', 'ok', 'seconds', 'step']);
      expect(typeof fields.step).toBe('string');
      expect(typeof fields.attempt).toBe('number');
      expect(typeof fields.seconds).toBe('number');
      expect(typeof fields.ok).toBe('boolean');
    }
    expect(steps.reduce((sum, step) => sum + Number(data(step).seconds), 0) / 60).toBeGreaterThan(facts.workedMinutes ?? Infinity);
    expect(steps.some(step => data(step).ok === false)).toBe(true);
    expect(facts.idleMinutes).toBe(result.idleMs / 60_000);
    expect(facts.idleMinutes).toBeGreaterThan(0);
    expect(facts.confessions.length).toBeGreaterThan(0);
    expect(facts.confessions).toEqual(events.filter(event => event.level !== 'INFO')
      .map(event => ({ at: event.time, text: event.message, kind: event.kind, item: event.item ?? null })));
    expect(facts.spans).toHaveLength(result.items.length);
    for (const item of result.items) {
      const start = events.find(event => event.item === item.key && event.kind === 'started' && data(event).epoch === 'write-1');
      expect(facts.spans).toContainEqual({ name: item.name, from: start?.time, to: item.closed });
    }
    expect(facts.base).toBe(firstBase);
    expect(facts.cards.filter(card => card.title !== 'late').every(card => card.base === firstBase)).toBe(true);
    expect(facts.cards.find(card => card.title === 'late')?.base).toBe(laterBase);
    expect(laterBase).not.toBe(firstBase);
    expect(await status(night)).toMatch(/ended at \d{2}:\d{2}/u);
    for (const report of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(report).toContain('test/repository');
      expect(report).not.toContain('Repository: unknown');
    }
  });
}, 240_000);

it('keeps a single post-probe span across reopening and distinguishes an interrupted night from a running or ended crew', async () => {
  await withCollectedNight(async night => {
    const stop = new AbortController();
    night.tools.tirion = async options => {
      await Promise.resolve();
      night.advance(2000);
      stop.abort(new Error('Fixture stop during rewrite'));
      options.signal?.throwIfAborted();
      throw new Error('Rewrite did not receive the stop');
    };
    const interrupted = await night.run({ signal: stop.signal });
    expect(interrupted.stopped).toBe('interrupted');
    expect(interrupted.shift.ended).toBeNull();
    const before = await readFacts(night.paths);
    expect(before.spans).toEqual([]);
    const first = night.tools.durable.ledger.events().find(event => event.kind === 'started' && data(event).epoch === 'write-1');
    expect(first).toBeDefined();
    night.release();
    const stopped = await status(night);
    expect(stopped).toContain('stopped without an end at');
    expect(stopped).toContain('1 change was open.');
    expect(stopped).toContain('npx ripcord start');
    expect(stopped).not.toContain('running since');
    night.advance(120_000);
    await night.reopen();
    const result = await night.run({ resumeShiftId: interrupted.shift.id, onShift: (shift, resumed) => {
      expect(resumed).toBe(true);
      const last = night.tools.durable.ledger.events().at(-1);
      expect(last?.kind).toBe('resumed');
      expect(last ? data(last).items : []).toContainEqual({ item: first?.item, step: 'rewrite' });
      night.tools.durable.ledger.appendEvent({ shift: shift.id, level: 'INFO', kind: 'program-start', message: 'Resume callback ran.' });
    } });
    expect(result.shift.id).toBe(interrupted.shift.id);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.outcome).toBe('ready');
    const facts = await readFacts(night.paths);
    expect(facts.repo).toBe(night.target.repo);
    expect(facts.utcOffsetMinutes).toBe(before.utcOffsetMinutes);
    expect(facts.spans).toEqual([{ name: result.items[0]?.name, from: first?.time, to: result.items[0]?.closed }]);
    expect(facts.restarts).toHaveLength(1);
    expect(facts.restarts[0]?.downMinutes).toBe(2);
    expect(night.tools.durable.ledger.events().filter(event => event.kind === 'shift-started')).toHaveLength(1);
    expect(await status(night)).toMatch(/ended at \d{2}:\d{2}/u);
  }, ['clean']);
}, 240_000);

it('ends with an unknown canary when no gate judgment was stored and never reports that it let the bug through', async () => {
  await withCollectedNight(async night => {
    night.tools.sonar.gate = () => {
      night.advance(1000);
      return Promise.reject(new Unavailable('SonarQube is unavailable'));
    };
    const result = await night.run();
    expect(result.shift.ended).not.toBeNull();
    expect(result.canary).toBe('unknown');
    const facts = await readFacts(night.paths);
    expect(facts.canary.result).toBe('unknown');
    expect(facts.cards.every(card => card.outcome !== 'ready')).toBe(true);
    for (const report of [renderMarkdown(facts), renderHtml(facts)]) {
      expect(report).not.toContain('let our planted bug through');
      expect(report).not.toContain('SonarQube did not reject the known bug');
      expect(report).toMatch(/(?:unknown|not checked|not judged|never judged)/u);
    }
  }, ['clean']);
}, 240_000);
