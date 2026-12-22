import type { DurableEvent, Ledger, Shift, WorkItem } from '../durable/ledger.js';
import type { Git } from '../git/git.js';
import type { Baseline, Evidence } from '../pipeline/tools.js';
import { payload } from '../pipeline/state.js';
import type { Card, ReportFacts } from './types.js';
import { collectedCard } from './collect-card.js';
import { gateErrorCount, itemEvidence, object, storedValue, type Journal } from './collect-journal.js';
import { changeSpans, lessonFacts, outageFacts, restartFacts, workingMinutes } from './collect-history.js';
import { templateHeadline } from '../crew/headline.js';
import { summarize } from './summarize.js';
import { collectedVersions } from './collect-versions.js';

export interface CollectOptions {
  ledger: Ledger; journal: Journal; evidence: Pick<Evidence, 'read'>; git: Git; shift: Shift | string;
  repo?: string; lessonsFile?: string; now?: Date; program?: { version: string; commit: string | null };
}
function baselineFacts(baseline: Baseline): ReportFacts['baseline'] {
  const identity = (entry: Baseline['knownRed'][number]) => ({ file: entry.file, name: entry.test.name });
  return { tests: baseline.files.reduce((n, file) => n + file.tests.length, 0), files: baseline.files.length,
    checks: baseline.checks.map(check => ({ name: check.name, state: check.passed ? 'green' : 'red' })),
    knownRed: baseline.knownRed.map(identity), unstable: baseline.unstable.map(identity), excluded: baseline.excluded };
}
function spending(ledger: Ledger, shift: string): ReportFacts['spend'] {
  const rows = ledger.database.prepare('SELECT s.source, SUM(COALESCE(s.settled,s.reserved)) AS micros, SUM(s.settled IS NULL) AS unknown FROM spend s JOIN work_item w ON w.key=s.item WHERE w.shift=? GROUP BY s.source').all(shift);
  const amount = (source: string): number => Number(rows.find(row => row.source === source)?.micros ?? 0);
  return { tirionMicros: amount('tirion'), omegaMicros: amount('omega'), unknownCalls: rows.reduce((n, row) => n + Number(row.unknown), 0),
    estimated: true, note: 'Estimated from stored settlements and open reservations, not a bill; unrecorded usage is unknown.' };
}
function recordedMinutes(events: DurableEvent[], kind: string, field: string, divisor: number): number | null {
  const values = events.filter(event => event.kind === kind).map(event => object(event.data)[field]);
  if (!values.length || values.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  return values.reduce<number>((total, value) => total + Number(value) / divisor, 0);
}
function excludedCounts(items: WorkItem[]): Record<string, number> {
  const left: Record<string, number> = {};
  for (const item of items.filter(item => /^survey(?:-|$)/u.test(item.name))) {
    for (const [reason, count] of Object.entries(object(object(item.payload).excluded))) {
      if (typeof count === 'number') left[reason] = (left[reason] ?? 0) + count;
    }
  }
  return left;
}
function nightContext(events: DurableEvent[], fallback: string | undefined): Pick<ReportFacts, 'repo' | 'utcOffsetMinutes'> {
  const data = object(events.find(event => event.kind === 'shift-started')?.data);
  const repo = typeof data.repo === 'string' ? data.repo : fallback ?? 'unknown';
  return { repo, ...(typeof data.utcOffsetMinutes === 'number' && Number.isInteger(data.utcOffsetMinutes)
    ? { utcOffsetMinutes: data.utcOffsetMinutes } : {}) };
}
export async function collectFacts(options: CollectOptions): Promise<ReportFacts> {
  const { ledger, journal, evidence, git } = options;
  const shift = typeof options.shift === 'string' ? ledger.requireShift(options.shift) : options.shift;
  const items = ledger.items(shift.id);
  const changes = items.filter(item => /^c-[a-f\d]{10}$/iu.test(item.name));
  const cards: Card[] = [], pendingCards: Card[] = [];
  let gateErrors = 0;
  for (const item of changes) {
    const records = await journal.list({ taskId: item.key });
    gateErrors += gateErrorCount(records);
    const card = collectedCard(item, await itemEvidence(item, records, evidence));
    (item.closed === null ? pendingCards : cards).push(card);
  }
  const records = await journal.list({ taskId: `${shift.id}/canary` });
  const gate = object(records.find(row => row.stepId === 'gate' && row.status === 'succeeded')?.result);
  const published = object(records.find(row => row.stepId === 'publish' && row.status === 'succeeded')?.result);
  const events = ledger.events().filter(event => event.shift === shift.id);
  const context = nightContext(events, options.repo), { repo } = context;
  const left = excludedCounts(items);
  const baselinePath = changes[0] ? payload(changes[0]).baseline : object(items.find(item => item.name === 'survey')?.payload).baseline;
  const baseline = typeof baselinePath === 'string' ? baselineFacts(storedValue<Baseline>(await evidence.read(baselinePath))) : null;
  const idleMinutes = recordedMinutes(events, 'idle-time', 'milliseconds', 60_000);
  const restarts = restartFacts(events);
  const traces = events.filter(event => event.kind === 'trace-file').map(event => object(event.data))
    .flatMap(data => typeof data.id === 'string' && typeof data.file === 'string' ? [{ id: data.id, file: data.file }] : []);
  const facts: ReportFacts = { mode: shift.mode, shift: shift.id, ...context, base: shift.baseCommit,
    spans: changeSpans(changes, events), versions: collectedVersions(events, options.program?.version),
    baseTitle: (await git.run(['show', '-s', '--format=%s', shift.baseCommit])).trimEnd(),
    writtenAt: (options.now ?? new Date()).toISOString(), started: shift.started, ended: shift.ended, plannedEnd: shift.plannedEnd,
    workedMinutes: workingMinutes(events), traces,
    idleMinutes, restarts, scope: { taken: changes.length, left }, baseline,
    canary: { result: gate.result === 'rejected' || gate.result === 'not_rejected' ? gate.result : 'unknown',
      pull: typeof published.url === 'string' ? published.url : null,
      conditions: Array.isArray(object(gate.gate).conditions) ? storedValue<unknown[]>(object(gate.gate).conditions).map(condition => JSON.stringify(condition)) : [] },
    spend: { ...spending(ledger, shift.id), unknownRuns: new Set(events.filter(event => event.kind === 'cost-unknown')
      .map(event => object(event.data).reservation ?? event.sequence)).size }, gateErrors, sonarFound: [...cards, ...pendingCards].reduce((n, card) => n + (card.sonar?.issues.length ?? 0), 0),
    headline: 'The stored night', sentence: 'Only recorded checks appear below.', collectedHeadline: true, cards, pendingCards,
    changes: changes.map(item => ({ ...payload(item).change, name: item.name })),
    lessons: lessonFacts(options.lessonsFile, shift.id, [...cards, ...pendingCards], repo),
    confessions: events.filter(event => event.level !== 'INFO')
      .map(event => ({ at: event.time, text: event.message, kind: event.kind, item: event.item ?? null })),
    outages: outageFacts(events, shift.ended), ...(options.program ? { program: options.program } : {}),
  };
  const summary = summarize(facts);
  const fallback = templateHeadline({ counts: { ...summary.outcomes, readyHard: summary.readyBeyondGit },
    names: changes.map(item => item.name), hours: (facts.workedMinutes ?? 0) / 60, restarts: restarts.length });
  const saved = object(events.findLast(event => event.kind === 'headline')?.data);
  const headline = typeof saved.headline === 'string' && typeof saved.sentence === 'string' ? saved : fallback;
  facts.headline = shift.ended === null ? fallback.headline : String(headline.headline);
  facts.sentence = shift.ended === null ? fallback.sentence : String(headline.sentence);
  return facts;
}
