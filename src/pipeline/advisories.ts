import { dateFlaws, recentAdvisories } from '../changes/published.js';
import { advisoryHistoryEvent, knownAdvisoryIds } from '../changes/advisory-history.js';
import { countText } from '../durable/count.js';
import { BadAdvisoryAnswer } from '../crew/errors.js';
import type { AdvisoryComparison } from '../crew/types.js';
import type { PublishedAdvisory } from '../github/github.js';
import { CrewCallBudgetRefused, Unavailable, type Shift, type WorkItem } from '../durable/index.js';
import type { EventInput } from '../durable/ledger.js';
import { meteredTools } from './meter.js';
import { advisoryOrder } from './advisory-order.js';
import { surveyPauses } from './survey-retry.js';
import { json, payload, reasonOf, throwIfBudgetExceeded, value } from './state.js';
import type { Change, Tools } from './tools.js';

interface Input { changes: Change[]; advisories: PublishedAdvisory[]; fetched?: PublishedAdvisory[] }
type Comparisons = Record<string, AdvisoryComparison>;

async function compare(tools: Tools, advisory: PublishedAdvisory, changes: Change[], signal?: AbortSignal): Promise<AdvisoryComparison> {
  const readDiff = async (name: string): Promise<string> => {
    const change = changes.find(change => change.name === name);
    if (!change) throw new Error('Unknown change in advisory comparison');
    if (!change.files.source.length) return '';
    return tools.hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color',
      '--no-renames', '--unified=0', change.parent, change.commit, '--', ...change.files.source]);
  };
  try {
    return await tools.crew.matchAdvisory(advisory, changes.map(change => ({ name: change.name,
      title: change.title, date: change.date, files: change.files.source })), readDiff, signal ? { signal } : {});
  } catch (error) {
    signal?.throwIfAborted();
    if (!(error instanceof BadAdvisoryAnswer) && !(error instanceof CrewCallBudgetRefused)) throw error;
    return { matches: [], unchecked: [error.message] };
  }
}

async function compareOne(tools: Tools, item: WorkItem, advisory: PublishedAdvisory, changes: Change[], signal?: AbortSignal) {
  const result = await tools.durable.runSteps({ item: item.key, epoch: `advisory-${advisory.ghsa_id}`,
    ...(signal ? { signal } : {}), steps: [{ id: advisory.ghsa_id,
      run: async () => json(await compare(tools, advisory, changes, signal)) }] });
  throwIfBudgetExceeded(result);
  signal?.throwIfAborted();
  if (result.status === 'unavailable') return result;
  const comparison: AdvisoryComparison = result.status === 'succeeded' ? value(result.results[advisory.ghsa_id])
    : { matches: [], unchecked: [reasonOf(result.evidence)] };
  return { status: 'finished' as const, comparison };
}

async function savedComparisons(tools: Tools, item: WorkItem): Promise<Comparisons> {
  const results: Comparisons = {};
  const saved = await tools.durable.journal.list({ taskId: item.key, status: 'succeeded' });
  for (const row of saved) {
    if (row.epochId === `advisory-${row.stepId}`) results[row.stepId] = value<AdvisoryComparison>(row.result);
  }
  return results;
}

function endPass(input: Input, results: Comparisons, lastPass: boolean, reasons: Record<string, string>, unavailable?: Unavailable): Comparisons {
  if (unavailable && !lastPass) throw unavailable;
  if (unavailable) {
    for (const advisory of input.advisories) results[advisory.ghsa_id] ??= {
      matches: [], unchecked: [reasons[advisory.ghsa_id] ?? unavailable.message],
    };
  }
  return results;
}

interface ComparisonClock { usedMs: number; lastEnd?: number; outageAt?: number; finished: Comparisons }
const comparisonClocks = new WeakMap<Tools['durable']['ledger'], Map<string, ComparisonClock>>();
function comparisonClock(tools: Tools, item: WorkItem): ComparisonClock {
  const clocks = comparisonClocks.get(tools.durable.ledger) ?? new Map<string, ComparisonClock>();
  comparisonClocks.set(tools.durable.ledger, clocks);
  const clock = clocks.get(item.key) ?? { usedMs: 0, finished: {} };
  clocks.set(item.key, clock);
  return clock;
}
function comparisonExpired(clock: ComparisonClock): boolean {
  return clock.usedMs >= 90 * 60_000;
}
async function countedComparison(tools: Tools, item: WorkItem, advisory: PublishedAdvisory, input: Input,
  clock: ComparisonClock, signal?: AbortSignal) {
  const started = tools.clock.now().getTime();
  try { return await compareOne(tools, item, advisory, input.changes, signal); }
  finally { clock.usedMs += Math.min(Math.max(0, tools.clock.now().getTime() - started), 5 * 60_000); }
}
function stopComparison(input: Input, results: Comparisons): Comparisons {
  for (const advisory of input.advisories) results[advisory.ghsa_id] ??= {
    matches: [], unchecked: ['the comparison was stopped after 90 minutes'],
  };
  return results;
}
function outageExpired(clock: ComparisonClock): boolean {
  return clock.outageAt !== undefined && clock.usedMs - clock.outageAt >= 30 * 60_000;
}

async function comparisonPass(tools: Tools, item: WorkItem, input: Input, signal?: AbortSignal): Promise<Comparisons> {
  if (!input.changes.length) return {};
  const clock = comparisonClock(tools, item);
  const started = tools.clock.now().getTime();
  if (clock.lastEnd !== undefined) clock.usedMs += Math.min(Math.max(0, started - clock.lastEnd), Math.max(...surveyPauses));
  try {
    const results = { ...await savedComparisons(tools, item), ...clock.finished };
    return await runComparisonPass(tools, item, input, clock, results, signal);
  } finally {
    clock.lastEnd = tools.clock.now().getTime();
  }
}
async function runComparisonPass(tools: Tools, item: WorkItem, input: Input, clock: ComparisonClock,
  results: Comparisons, signal?: AbortSignal): Promise<Comparisons> {
  let lastPass = outageExpired(clock);
  let consecutive = 0;
  let unavailable: Unavailable | undefined;
  const reasons: Record<string, string> = {};
  for (const advisory of advisoryOrder(tools, item, input.advisories)) {
    if (results[advisory.ghsa_id]) continue;
    if (comparisonExpired(clock)) return stopComparison(input, results);
    const result = await countedComparison(tools, item, advisory, input, clock, signal);
    if (result.status === 'finished') {
      results[advisory.ghsa_id] = result.comparison; clock.finished[advisory.ghsa_id] = result.comparison;
      consecutive = 0; delete clock.outageAt; lastPass = false;
      continue;
    }
    clock.outageAt ??= clock.usedMs;
    unavailable = new Unavailable(result.evidence, result.retryAfterMs);
    reasons[advisory.ghsa_id] = result.evidence;
    consecutive++;
    if (consecutive === 2) break;
  }
  if (comparisonExpired(clock)) return stopComparison(input, results);
  return endPass(input, results, lastPass, reasons, unavailable);
}

function matchedChanges(input: Input, results: Comparisons): Change[] {
  const ids = new Map<string, string[]>();
  for (const advisory of input.advisories) {
    for (const match of results[advisory.ghsa_id]?.matches ?? []) ids.set(match.name, [...ids.get(match.name) ?? [], advisory.ghsa_id]);
  }
  const changes = input.changes.map(change => change.flaw !== null || !ids.has(change.name) ? change
    : { ...change, flaw: ids.get(change.name)?.join(' or ') ?? null, flawFrom: 'crew' as const });
  const dated = dateFlaws(changes, input.advisories);
  return changes.map(change => dated.has(change.name) ? { ...change, flaw: dated.get(change.name) ?? null, flawFrom: 'date' } : change);
}

function historyEvents(tools: Tools, item: WorkItem, input: Input): EventInput[] {
  const ledger = tools.durable.ledger;
  const previous = knownAdvisoryIds(ledger, item.shift);
  const fetched = input.fetched ?? input.advisories;
  const compared = new Set(input.changes.map(change => change.name));
  const older = previous !== null && ledger.items(item.shift).some(other => /^c-[a-f\d]{10}$/u.test(other.name) && !compared.has(other.name));
  const events: EventInput[] = older ? fetched.filter(advisory => !previous.includes(advisory.ghsa_id))
    .map(advisory => ({ shift: item.shift, item: item.key, kind: 'advisory-unchecked', level: 'WARN',
      message: `${advisory.ghsa_id} was published during the night; the changes listed before were not compared with it`, data: { id: advisory.ghsa_id } })) : [];
  const known = advisoryHistoryEvent(ledger, item.shift, fetched);
  if (known) events.push(known);
  return events;
}

function comparisonEvents(tools: Tools, item: WorkItem, input: Input, results: Comparisons): EventInput[] {
  return input.advisories.flatMap(advisory => {
    const comparison = results[advisory.ghsa_id];
    if (!comparison) return [];
    const events: EventInput[] = comparison.unchecked.length ? [{ shift: item.shift, item: item.key, kind: 'advisory-unchecked', level: 'WARN',
      message: `${advisory.ghsa_id} could not be compared with the changes: ${tools.redact(comparison.unchecked.join('; ')).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 500)}`, data: { id: advisory.ghsa_id } }] : [];
    for (const match of comparison.matches) events.push({ shift: item.shift, item: item.key, kind: 'advisory-match', level: 'INFO',
      message: `${match.name} fixed ${advisory.ghsa_id}: "${tools.redact(match.quote).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').slice(0, 160)}"`, data: { word: 'ADVISORY' } });
    return events;
  });
}

function summaryEvent(item: WorkItem, input: Input, changes: Change[], results: Comparisons): EventInput[] {
  if (!changes.length) return [];
  const compared = input.advisories.filter(advisory => results[advisory.ghsa_id]?.unchecked.length === 0).length;
  const unchecked = input.advisories.length - compared;
  const missing = unchecked ? `, ${String(unchecked)} could not be compared` : '';
  const count = (from: Change['flawFrom']): number => changes.filter(change => change.flaw !== null && change.flawFrom === from).length;
  return [{ shift: item.shift, item: item.key, kind: 'advisories-complete', level: 'INFO', data: { word: 'ADVISORY' },
    message: `${countText(compared, 'published advisory', 'published advisories')} compared with ${countText(changes.length, 'change')}${missing}. ${countText(changes.filter(change => change.flaw !== null).length, 'change')} fixed one: ${countText(count('message') + count('code'), 'says so', 'say so')}, ${countText(count('crew'), 'matched by the crew', 'matched by the crew')}, ${countText(count('date'), 'by its date', 'by their dates')}.` }];
}

function finish(tools: Tools, item: WorkItem, input: Input, results: Comparisons): void {
  const ledger = tools.durable.ledger;
  const changes = matchedChanges(input, results);
  const updates = changes.flatMap(change => {
    const current = ledger.requireItem(`${item.shift}/${change.name}`), stored = payload(current);
    return current.closed !== null ? [] : [{ key: current.key, payload: json({ ...stored, advisoriesPending: false,
      change: stored.change.flaw !== null ? stored.change : { ...stored.change, flaw: change.flaw, flawFrom: change.flawFrom } }) }];
  });
  const events = [...historyEvents(tools, item, input), ...comparisonEvents(tools, item, input, results), ...summaryEvent(item, input, changes, results)];
  ledger.closeItem(item.key, 'not_checked', 'Published advisories compared.', undefined, { updates, events });
}

export async function compareAdvisories(tools: Tools, shift: Shift, epoch: string, listed: Change[], advisories: PublishedAdvisory[], signal?: AbortSignal): Promise<void> {
  const ledger = tools.durable.ledger;
  const changes = listed.flatMap(change => {
    const current = ledger.requireItem(`${shift.id}/${change.name}`), stored = payload(current);
    return current.closed === null && stored.advisoriesPending === true ? [stored.change] : [];
  });
  const item = ledger.addItem({ shift: shift.id, name: `advisories-${epoch}`, title: 'Compare published security advisories',
    payload: json({ changes, advisories: recentAdvisories(advisories, changes), fetched: advisories }) });
  if (item.closed !== null) return;
  const saved = value<Input>(item.payload);
  const input = saved.fetched === undefined
    ? { changes, advisories: recentAdvisories(advisories, changes), fetched: advisories } : saved;
  const results = await comparisonPass(meteredTools(tools, item.key), item, input, signal);
  signal?.throwIfAborted();
  finish(tools, item, input, results);
}
