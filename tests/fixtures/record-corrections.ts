import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { runShift } from '../../src/pipeline/shift.js';
import { refusalDescription } from '../../src/pipeline/refusals.js';
import { endLine, surveyLine } from '../../src/pipeline/log.js';
import { stepResultText } from '../../src/pipeline/step-text.js';
import { probeProgress } from '../../src/pipeline/survey.js';
import { heartbeatLine } from '../../src/pipeline/texts.js';
import { outcomeCount } from '../../src/cli/presentation.js';
import { restartFacts } from '../../src/report/collect-history.js';
import { timelineHours } from '../../src/report/timeline.js';
import { renderHtml, renderMarkdown } from '../../src/report/index.js';
import { style } from '../../src/report/style.js';
import { doctor, type DoctorServices } from '../../src/cli/doctor.js';
import { nightWorld } from './night-world.js';
import { fullNight, makeCard } from './report-night.js';
import { targetInput, withDirectory } from './repo.js';

async function recovered(ended: boolean, pinned: boolean): Promise<void> {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      const ledger = world.durable.ledger;
      ledger.appendEvent({ shift: 'night', kind: 'heartbeat', level: 'INFO', message: 'Still working.' });
      ledger.reserve({ id: 'headline', item: item.key, source: 'omega', capMicros: 100, budgetMicros: 1000 });
      if (ended) ledger.endShift('night');
      world.advance(3_600_000);
      await runShift({ ...world.tools, tools: world.tools, steps: world.steps, ...(pinned ? { resumeShiftId: 'night' } : {}) });
      assert.equal(ledger.events(0, { shift: 'night', kind: 'resumed' }).length, 1);
      assert.equal(ledger.reservations(item.key, '').filter(slot => slot.settled === null).length, 0);
      const facts = restartFacts(ledger.events(0, { shift: 'night' }));
      assert.equal(facts.length, 1);
      const report = renderMarkdown({ ...fullNight(), restarts: facts });
      assert.doesNotMatch(report, /no restarts|found no crashes/u);
    } finally { await world.close(); }
  });
}
function gap(): void {
  const card = makeCard(1, 'ready');
  const facts = { ...fullNight(), started: '2030-01-01T00:00:00Z', ended: '2030-01-01T03:00:00Z',
    cards: [card], spans: [{ name: card.name, from: '2030-01-01T00:00:00Z', to: '2030-01-01T00:01:00Z' }],
    restarts: [{ at: '2030-01-01T02:01:00Z', downMinutes: 120, interrupted: [], kept: 0 }] };
  assert.match(timelineHours(facts)[0]?.events.join(' ') ?? '', /last sign of life 00:01, back at 02:01 \(2 h later\)/u);
  assert.equal(timelineHours(facts)[2]?.events.length, 0);
  for (const output of [renderHtml(facts), renderMarkdown(facts)]) assert.doesNotMatch(output, /killed at/u);
  const stopped = { ...facts, restarts: facts.restarts.map(event => ({ ...event, stoppedByHand: true })) };
  assert.match(renderMarkdown(stopped), /stopped by hand, last sign of life 00:01/u);
}
function damage(): void {
  const rows = [11, 22, 33, 44].map(pr => ({ commit: String(pr), title: `Change (#${String(pr)})`, test: { name: 'the test' } }));
  const describe = (count: number): string | undefined => refusalDescription('suite', { witness: { verdict: 'tangled', damage: rows.slice(0, count) } });
  assert.equal(describe(1), 'broke 1 test of #11, "the test"');
  assert.equal(describe(3), 'broke 1 test of #11, "the test", 1 of #22 and 1 of #33');
  assert.equal(describe(4), 'broke 1 test of #11, "the test", 1 of #22, 1 of #33 and 1 more change');
  assert.equal(refusalDescription('suite', { witness: { verdict: 'tangled', damage: [rows[0], rows[0], rows[1]] } }),
    'broke 2 tests of #11, "the test" and 1 of #22');
}
async function sleep(): Promise<void> {
  await withDirectory(async root => {
    await writeFile(join(root, 'ripcord.target.json'), JSON.stringify(targetInput));
    for (const hibernate of ['0x00000708 0x00000000', 'unreadable', 'throw', '0x00000000 0x00000000']) {
      const lines: string[] = [], queried: string[] = [];
      const services: DoctorServices = {
        run: (command, args) => {
          if (command === 'powercfg') {
            queried.push(args.at(-1) ?? '');
            if (args.at(-1) === 'STANDBYIDLE') return Promise.resolve('0x00000000 0x00000000');
            return hibernate === 'throw' ? Promise.reject(new Error('Unavailable')) : Promise.resolve(hibernate);
          }
          if (command === 'gh' && args[0] === 'repo') return Promise.resolve(JSON.stringify({ isFork: true, owner: { login: 'test' } }));
          return Promise.resolve('1.2.3');
        },
        disk: () => Promise.resolve(50_000_000_000), memory: () => 8_000_000_000,
        model: () => Promise.resolve(), probe: () => Promise.resolve({ level: 'ok', message: 'Signed in' }),
        sonar: () => Promise.resolve(), platform: 'win32', temporary: root, node: '22.18.0',
      };
      await doctor(root, {}, { interactive: false, write: text => { lines.push(text); }, question: () => Promise.resolve('') }, services);
      assert.deepEqual(queried, ['STANDBYIDLE', 'HIBERNATEIDLE']);
      if (hibernate.startsWith('0x00000708')) {
        assert.match(lines.join(' '), /hibernates after 30 min/u);
        assert.match(lines.join(' '), /hibernate-timeout-ac 0/u);
      } else if (hibernate === 'throw' || hibernate === 'unreadable') {
        assert.match(lines.join(' '), /hibernate time on mains power could not be read/u);
        assert.doesNotMatch(lines.join(' '), /does not hibernate/u);
      }
    }
  });
}
function grammar(): void {
  for (const count of [0, 1, 2]) {
    assert.match(stepResultText('suite', { noticedCount: count }), new RegExp(`${String(count)} ${count === 1 ? 'test notices' : 'tests notice'} the undo`, 'u'));
    assert.match(surveyLine(count, count, { root: count }), new RegExp(`${String(count)} ${count === 1 ? 'change' : 'changes'} from the last ${String(count)} ${count === 1 ? 'day' : 'days'}`, 'u'));
  }
  assert.match(surveyLine(1, 1, { root: 1 }), /Left out: 1 root commit\./u);
  assert.match(surveyLine(1, 1, { 'branch-merge': 1 }), /Left out: 1 branch merge\./u);
  assert.match(probeProgress(['conflict'], 1), /1 conflicts\./u);
  assert.match(heartbeatLine({ minutesLeft: 1, open: 1, closed: 0, micros: 0, workers: [], freeMemoryMb: 1024, unknownCalls: 1 }), /1 call without a price/u);
}
function layout(): void {
  assert.match(style, /@media\(min-width:640px\).*\.undo\{white-space:nowrap;overflow-wrap:normal\}/u);
  for (const viewport of [1280, 800]) {
    const available = Math.min(880, viewport) - 48;
    // Default 16px root, code no larger than 16px at 0.65em per glyph; unbroken header words
    // fit in 6, 5 and 6 root-em characters. Four cells add 64px horizontal padding.
    const command = 'npx ripcord undo c-0123456789'.length * 16 * 0.65;
    const minimum = Math.max(560, command + (6 + 5 + 6) * 16 + 4 * 16);
    assert.ok(minimum <= available, `${String(minimum)}px must fit ${String(available)}px`);
  }
  for (const output of [renderMarkdown(fullNight()), renderHtml(fullNight())]) {
    assert.match(output, /same result/u);
    assert.doesNotMatch(output, /could, and we got the same/u);
  }
}
function lesson(): void {
  const facts = fullNight();
  for (const output of [renderHtml(facts), renderMarkdown(facts)]) {
    assert.match(output, /The planner read it before #/u);
    assert.doesNotMatch(output, /It helped with/u);
  }
}
async function ending(): Promise<void> {
  await withDirectory(async root => {
    const world = await nightWorld(root);
    try {
      const item = await world.addItem();
      world.durable.ledger.closeItem(item.key, 'gave_up', 'Stopped.');
      assert.match(endLine(world.tools, 'night', 'The planned end was reached'), /1 given up/u);
      assert.equal(outcomeCount('gave_up', 5), '5 given up');
      assert.equal(outcomeCount('tangled', 1), '1 needs other undos first');
      assert.equal(outcomeCount('brings_back', 3), '3 would bring back known flaws');
      assert.equal(outcomeCount('not_checked', 107), '107 not checked');
    } finally { await world.close(); }
  });
}
export const recordCases: [string, () => void | Promise<void>][] = [
  ['counts a restart after the planned end', async () => { await recovered(false, false); await recovered(false, true); }],
  ['places the last sign of life before the return', gap],
  ['settles and counts a restart during the final headline', () => recovered(true, true)],
  ['counts damaged tests separately for each change', damage],
  ['reads sleep and hibernation independently', sleep],
  ['uses singular sentences only for one', grammar],
  ['keeps the desktop undo command on one line within the table', layout],
  ['describes a lesson as read rather than helpful', lesson],
  ['uses status outcome words on the final log line', ending],
];
