import { dateFlaws, recentAdvisories } from '../changes/published.js';
import { advisoryHistoryEvent, knownAdvisoryIds } from '../changes/advisory-history.js';
import { countText } from '../durable/count.js';
import { BadAdvisoryAnswer } from '../crew/errors.js';
import type { AdvisoryComparison } from '../crew/types.js';
import type { PublishedAdvisory } from '../github/github.js';
import { CrewCallBudgetRefused, Unavailable, type Shift, type WorkItem } from '../durable/index.js';
import type { EventInput } from '../durable/ledger.js';
import { meteredTools } from './meter.js';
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

function endPass(input: Input, results: Comparisons, lastPass: boolean, unavailable?: Unavailable): Comparisons {
  if (unavailable && !lastPass) throw unavailable;
  if (unavailable) {
    for (const advisory of input.advisories) results[advisory.ghsa_id] ??= { matches: [], unchecked: [unavailable.message] };
  }
  return results;
}

async function comparisonPass(tools: Tools, item: WorkItem, input: Input, signal?: AbortSignal): Promise<Comparisons> {
  if (!input.changes.length) return {};
  const results = await savedComparisons(tools, item);
  const lastPass = tools.clock.now().getTime() >= Date.parse(item.added) + 30 * 60_000;
  let consecutive = 0;
  let unavailable: Unavailable | undefined;
  for (const advisory of input.advisories) {
    if (results[advisory.ghsa_id]) continue;
    const result = await compareOne(tools, item, advisory, input.changes, signal);
    if (result.status === 'finished') { results[advisory.ghsa_id] = result.comparison; consecutive = 0; continue; }
    unavailable = new Unavailable(result.evidence, result.retryAfterMs);
    if (lastPass) results[advisory.ghsa_id] = { matches: [], unchecked: [result.evidence] };
    consecutive++;
    if (consecutive === 2) break;
  }
  return endPass(input, results, lastPass, unavailable);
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

function summaryEvent(item: WorkItem, input: Input, changes: Change[]): EventInput[] {
  if (!changes.length) return [];
  const count = (from: Change['flawFrom']): number => changes.filter(change => change.flaw !== null && change.flawFrom === from).length;
  return [{ shift: item.shift, item: item.key, kind: 'advisories-complete', level: 'INFO', data: { word: 'ADVISORY' },
    message: `${countText(input.advisories.length, 'published advisory', 'published advisories')} compared with ${countText(changes.length, 'change')}. ${countText(changes.filter(change => change.flaw !== null).length, 'change')} fixed one: ${countText(count('message') + count('code'), 'says so', 'say so')}, ${countText(count('crew'), 'matched by the crew', 'matched by the crew')}, ${countText(count('date'), 'by its date', 'by their dates')}.` }];
}

function finish(tools: Tools, item: WorkItem, input: Input, results: Comparisons): void {
  const ledger = tools.durable.ledger;
  const changes = matchedChanges(input, results);
  const updates = changes.flatMap(change => {
    const current = ledger.requireItem(`${item.shift}/${change.name}`), stored = payload(current);
    return current.closed !== null ? [] : [{ key: current.key, payload: json({ ...stored, advisoriesPending: false,
      change: stored.change.flaw !== null ? stored.change : { ...stored.change, flaw: change.flaw, flawFrom: change.flawFrom } }) }];
  });
  const events = [...historyEvents(tools, item, input), ...comparisonEvents(tools, item, input, results), ...summaryEvent(item, input, changes)];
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
