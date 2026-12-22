import { createRedactor, type Redactor } from '../redact.js';
import type { DurableEvent, Ledger, Shift, WorkItem } from '../durable/ledger.js';
import { GitError, type Git } from '../git/git.js';
import type { Baseline, Evidence } from '../pipeline/tools.js';
import { emptyFacts, payload } from '../pipeline/state.js';
import type { Card, ReportFacts } from './types.js';
import { collectedCard } from './collect-card.js';
import { gateErrorCount, itemEvidence, object, storedValue, type Journal } from './collect-journal.js';
import { changeSpans, crashFacts, lessonFacts, outageFacts, restartFacts, workingMinutes } from './collect-history.js';
import { templateHeadline } from '../crew/headline.js';
import { summarize } from './summarize.js';
import { collectedProgram, collectedVersions } from './collect-versions.js';

export interface CollectOptions {
  ledger: Ledger; journal: Journal; evidence: Pick<Evidence, 'read'>; git: Git; shift: Shift | string;
  repo?: string; lessonsFile?: string; now?: Date; redact?: Redactor; program?: { version: string; commit: string | null };
}
function baselineFacts(baseline: Baseline): ReportFacts['baseline'] {
  const identity = (entry: Baseline['knownRed'][number]) => ({ file: entry.file, name: entry.test.name });
  return { tests: baseline.files.reduce((n, file) => n + file.tests.length, 0), files: baseline.files.length,
    checks: baseline.checks.map(check => ({ name: check.name, state: check.passed ? 'green' : 'red' })),
    knownRed: baseline.knownRed.map(identity), unstable: baseline.unstable.map(identity), excluded: baseline.excluded };
}
function spending(ledger: Ledger, shift: string, events: DurableEvent[]): ReportFacts['spend'] {
  const rows = ledger.database.prepare('SELECT s.source, SUM(s.settled) AS micros, SUM(CASE WHEN s.settled IS NULL THEN s.reserved ELSE 0 END) AS reserved FROM spend s JOIN work_item w ON w.key=s.item WHERE w.shift=? GROUP BY s.source').all(shift);
  const amount = (source: string): number => Number(rows.find(row => row.source === source)?.micros ?? 0);
  return { tirionMicros: amount('tirion'), omegaMicros: amount('omega'),
    reservedMicros: rows.reduce((n, row) => n + Number(row.reserved), 0),
    unknownCalls: new Set(events.filter(event => event.kind === 'cost-unknown')
      .map(event => object(event.data).reservation ?? event.sequence)).size,
    estimated: true, note: 'Spent estimates use stored settlements; open reservations are shown separately. This is not a bill; unrecorded usage is unknown.' };
}
function recordedMinutes(events: DurableEvent[], kind: string, field: string, divisor: number): number | null {
  const values = events.filter(event => event.kind === kind).map(event => object(event.data)[field]);
  if (!values.length || values.some(value => typeof value !== 'number' || !Number.isFinite(value))) return null;
  return values.reduce<number>((total, value) => total + Number(value) / divisor, 0);
}
function excludedCounts(items: WorkItem[]): Record<string, number> {
  const left: Record<string, number> = {};
  const newest = items.filter(item => /^survey(?:-|$)/u.test(item.name) && item.closed !== null)
    .sort((a, b) => a.added.localeCompare(b.added) || a.name.localeCompare(b.name, undefined, { numeric: true })).findLast(item => {
      const counts = object(item.payload).excluded;
      return counts !== null && typeof counts === 'object' && !Array.isArray(counts);
    });
  if (newest) {
    const item = newest;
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
async function optionalGit(git: Git, args: readonly string[]): Promise<string | undefined> {
  try { return await git.run(args); }
  catch (error) {
    if (error instanceof GitError && !error.aborted) return undefined;
    throw error;
  }
}
async function keptFiles(git: Git, item: WorkItem, card: Card): Promise<string[]> {
  if (card.final === null) return [];
  const diff = await optionalGit(git, ['diff', '--name-only', '--no-renames', '-z', card.base, card.final, '--']);
  if (diff === undefined) return [];
  const changed = new Set(diff.split('\0').filter(Boolean));
  return payload(item).change.files.other.filter(file => !changed.has(file));
}
async function evidenceCard(item: WorkItem, records: Awaited<ReturnType<Journal['list']>>, evidence: Pick<Evidence, 'read'>): Promise<Card> {
  try {
    const notes: string[] = [];
    const card = collectedCard(item, await itemEvidence(item, records, evidence, () => { notes.push(' Its evidence could not be read.'); }));
    card.sentence += notes.join('');
    return card;
  }
  catch {
    const card = collectedCard(item, emptyFacts(payload(item).change, 'unknown'));
    card.sentence += ' Its evidence could not be read.';
    return card;
  }
}

async function baselineEvidence(evidence: Pick<Evidence, 'read'>, path: unknown): Promise<ReportFacts['baseline']> {
  if (typeof path !== 'string') return null;
  try { return baselineFacts(storedValue<Baseline>(await evidence.read(path))); }
  catch { return null; }
}

function confessionEvent(event: DurableEvent): boolean {
  if (event.kind === 'crashed') return false;
  if (!/model.*overload/iu.test(event.message)) return event.level !== 'INFO';
  if (event.kind !== 'unavailable') return event.level === 'WARN' && ['survey-warning', 'headline-fallback'].includes(event.kind);
  const data = object(event.data);
  return event.level === 'INFO' && typeof data.epoch === 'string' && typeof data.step === 'string';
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
    const card = await evidenceCard(item, records, evidence);
    card.sonarReanalyses = ledger.events(0, { item: item.key, kind: 'sonar-reanalysis' }).length;
    card.kept = await keptFiles(git, item, card);
    (item.closed === null ? pendingCards : cards).push(card);
  }
  const records = await journal.list({ taskId: `${shift.id}/canary` });
  const gate = object(records.find(row => row.stepId === 'gate' && row.status === 'succeeded')?.result);
  const published = object(records.find(row => row.stepId === 'publish' && row.status === 'succeeded')?.result);
  const events = ledger.events().filter(event => event.shift === shift.id);
  const context = nightContext(events, options.repo), { repo } = context;
  const left = excludedCounts(items);
  const baselinePath = changes[0] ? payload(changes[0]).baseline : object(items.find(item => item.name === 'survey')?.payload).baseline;
  const baseline = await baselineEvidence(evidence, baselinePath);
  const idleMinutes = recordedMinutes(events, 'idle-time', 'milliseconds', 60_000);
  const restarts = restartFacts(events);
  const traces = events.filter(event => event.kind === 'trace-file').map(event => object(event.data))
    .flatMap(data => typeof data.id === 'string' && typeof data.file === 'string' ? [{ id: data.id, file: data.file }] : []);
  const facts: ReportFacts = { mode: shift.mode, shift: shift.id, ...context, base: shift.baseCommit,
    spans: changeSpans(changes, events), versions: collectedVersions(events), program: collectedProgram(events),
    baseTitle: (options.redact ?? createRedactor([]))((await optionalGit(git, ['show', '-s', '--format=%s', shift.baseCommit]) ?? '').trimEnd()),
    writtenAt: (options.now ?? new Date()).toISOString(), started: shift.started, ended: shift.ended, plannedEnd: shift.plannedEnd,
    workedMinutes: workingMinutes(events), traces,
    starts: events.filter(event => event.kind === 'started' && event.item !== undefined).map(event => ({ at: event.time, item: event.item ?? '',
      ...(typeof object(event.data).step === 'string' ? { step: String(object(event.data).step) } : {}) })),
    idleMinutes, restarts, scope: { taken: changes.length, left }, baseline,
    canary: { result: gate.result === 'rejected' || gate.result === 'not_rejected' ? gate.result : 'unknown',
      pull: typeof published.url === 'string' ? published.url : null,
      conditions: Array.isArray(object(gate.gate).conditions) ? storedValue<unknown[]>(object(gate.gate).conditions).map(condition => JSON.stringify(condition)) : [] },
    spend: { ...spending(ledger, shift.id, events), unknownRuns: new Set(events.filter(event => event.kind === 'cost-unknown')
      .map(event => object(event.data).reservation ?? event.sequence)).size }, gateErrors, sonarFound: [...cards, ...pendingCards].reduce((n, card) => n + (card.sonar?.issues.length ?? 0), 0),
    headline: 'The stored night', sentence: 'Only recorded checks appear below.', collectedHeadline: true, cards, pendingCards,
    changes: changes.map(item => ({ ...payload(item).change, name: item.name })),
    lessons: lessonFacts(options.lessonsFile, shift.id, [...cards, ...pendingCards], repo),
    crashes: crashFacts(events),
    confessions: events.filter(confessionEvent)
      .map(event => ({ at: event.time, text: event.message, kind: event.kind, item: event.item ?? null })),
    outages: outageFacts(events, shift.ended),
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
