import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { renderCard, renderHtml, renderMarkdown, summarize } from '../../src/report/index.js';
import { workingMinutes } from '../../src/report/collect-history.js';
import { ShiftLog, type DurableEvent } from '../../src/durable/index.js';
import { DrillLog } from '../../src/drill/log.js';
import { runCli } from '../../src/cli/commands.js';
import { createRedactor } from '../../src/redact.js';
import { fullNight, makeCard } from './report-night.js';
import { checkResumeBanner, resumeCases } from './durable-regressions.js';
import { withDirectory } from './repo.js';
import { terminal } from './cli-world.js';

function checkWithdrawals(): void {
  const card = makeCard(1, 'ready', { inspector: { verdict: 'no_objection', withdrawn: 'The newer guard is still present.', text: 'Reviewed again.', sawWholeDiff: true } });
  const facts = { ...fullNight(), cards: [card] };
  const sentence = 'The inspector first objected, then took it back: The newer guard is still present.';
  assert.ok(renderCard(card, facts).includes(sentence));
  for (const render of [renderMarkdown, renderHtml]) {
    const text = render(facts);
    assert.equal(text.split(sentence).length, 3);
    assert.ok(text.indexOf(sentence) < text.indexOf('The cards'));
    assert.ok(text.lastIndexOf(sentence) > text.indexOf('The cards'));
  }
}
function checkCommits(): void {
  const facts = fullNight();
  const [body = '', checks = ''] = renderHtml(facts).split('<h2>How to check this report</h2>');
  const [mdBody = '', mdChecks = ''] = renderMarkdown(facts).split('## How to check this report');
  const ids = [facts.base, ...facts.cards.flatMap(card => [card.commit, ...(card.final === null ? [] : [card.final])])];
  for (const id of ids) {
    assert.ok(!body.replace(/<[^<>]*>/gu, '').includes(id));
    assert.ok(body.includes('title="' + id + '"'));
    assert.ok(body.includes('>' + id.slice(0, 10) + '</span>'));
    assert.ok(!mdBody.replace(/<[^<>]*>/gu, '').includes(id));
    assert.ok(checks.includes(id));
    assert.ok(mdChecks.includes(id));
  }
  const card = makeCard(9, 'ready', { pr: null });
  const report = renderMarkdown({ ...facts, cards: [card] });
  const summary = /<summary>(.*?)<\/summary>/u.exec(report)?.[1] ?? '';
  assert.equal(summary.split(card.commit.slice(0, 10)).length, 2);
}
function checkNumbersAndCards(): void {
  const facts = fullNight(), s = summarize(facts);
  const section = renderMarkdown(facts).split('## The numbers')[1]?.split('| Fact | Value |')[0] ?? '';
  const numbers = Array.from(section.matchAll(/\d+/gu), match => Number(match[0]));
  assert.deepEqual(numbers, [s.sonarRejected, s.outcomes.ready, s.outcomes.tangled, s.outcomes.brings_back,
    s.outcomes.unwitnessed, s.outcomes.gave_up, s.outcomes.not_checked]);
  const drill = { ...facts, mode: 'drill' as const };
  for (const report of [renderHtml(drill), renderMarkdown(drill)]) {
    const summaries = Array.from(report.matchAll(/<details class="card(?: danger)?">\s*<summary>([\s\S]*?)<\/summary>/gu), match => match[1]);
    const detailedCount = facts.cards.filter(card => card.outcome !== 'not_checked' || card.attempts.length > 0).length;
    assert.equal(summaries.length, detailedCount);
    assert.ok(report.includes('<details class="waiting-cards"><summary>1 change without a result</summary>'));
    for (const summary of summaries) assert.match(summary ?? '', /^DRILL:/u);
    assert.equal(report.match(/<details class="technical"><summary>Technical details<\/summary>/gu)?.length, detailedCount);
    assert.doesNotMatch(report, /<details[^>]*\bopen\b/gu);
  }
}
function checkWorkingTime(): void {
  const event = (milliseconds: number, kind: string): DurableEvent => ({ sequence: milliseconds,
    time: new Date(Date.UTC(2030, 0, 1) + milliseconds).toISOString(), shift: 's', item: 's/a', kind,
    level: 'INFO', message: kind, data: { epoch: 'write-1', step: 'rewrite' } });
  assert.equal(workingMinutes([event(0, 'started'), event(1000, 'finished'), event(2000, 'started'),
    event(5000, 'finished'), event(6000, 'started'), event(13000, 'finished')]), 11000 / 60_000);
  assert.equal(workingMinutes([]), null);
  assert.equal(workingMinutes([event(0, 'started')]), null);
}
async function checkLog(root: string, zone: string, timestamp: string): Promise<void> {
  process.env.TZ = zone;
  const output: string[] = [], log = new DrillLog(join(root, zone.replaceAll('/', '-')), line => { output.push(line); });
  const event: DurableEvent = { sequence: 1, time: '2030-01-01T00:00:00.000Z', shift: 'drill', kind: 'resume', level: 'INFO', message: 'DRILL Planner continues\nnot a forged line', data: null };
  log.append(event);
  log.append({ ...event, kind: 'started', message: 'Inspector starts inspect.' }, 'START');
  assert.deepEqual(output, [`${timestamp} DRILL RESUME   Planner continues\\u000anot a forged line`, `${timestamp} DRILL START    Inspector starts inspect.`]);
  assert.equal(await readFile(log.file, 'utf8'), output.join('\n') + '\n');
  const live = new ShiftLog(join(root, zone.replaceAll('/', '-') + '.log'), createRedactor(['secret-value']));
  live.append({ ...event, kind: 'started' });
  live.append({ ...event, message: 'Live shift continues.' });
  const liveTime = timestamp.replace(' ', 'T').replace(' +', '+').replace(' -', '-');
  assert.equal(await readFile(live.file, 'utf8'), `${liveTime} RESUME   Live shift continues.\n`);
  live.append({ ...event, level: 'WARN', message: 'secret-value\nforged' }, 'RANK');
  assert.ok((await readFile(live.file, 'utf8')).endsWith(`${liveTime} WARN     [redacted]\\u000aforged\n`));
}
async function checkLogs(): Promise<void> {
  const original = process.env.TZ;
  try {
    await withDirectory(async root => {
      await checkLog(root, 'UTC', '2030-01-01 00:00:00 +00:00');
      await checkLog(root, 'Asia/Kolkata', '2030-01-01 05:30:00 +05:30');
      await checkLog(root, 'America/New_York', '2029-12-31 19:00:00 -05:00');
    });
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
}
checkWithdrawals();
checkCommits();
checkNumbersAndCards();
checkWorkingTime();
await checkLogs();
for (const kind of resumeCases) await checkResumeBanner(kind);
const io = terminal();
assert.equal(await runCli(['--help'], { terminal: io.output }), 0);
assert.ok(io.lines.join('\n').includes('start:'));
assert.doesNotMatch(io.lines.join('\n'), /(?:^|\n)night:|\bdrill\b/u);
console.log('Harness regression checks passed.');
