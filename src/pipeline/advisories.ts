import { dateFlaws, recentAdvisories } from '../changes/published.js';
import { countText } from '../durable/count.js';
import { BadAdvisoryAnswer } from '../crew/advisories.js';
import type { PublishedAdvisory } from '../github/github.js';
import { Unavailable, type Shift, type WorkItem } from '../durable/index.js';
import type { EventInput } from '../durable/ledger.js';
import { meteredTools } from './meter.js';
import { json, payload, reasonOf, throwIfBudgetExceeded, value } from './state.js';
import type { Change, Tools } from './tools.js';

interface Comparison { names: string[]; unchecked: string | null }
interface Input { changes: Change[]; advisories: PublishedAdvisory[] }

async function compare(tools: Tools, advisory: PublishedAdvisory, changes: Change[], signal?: AbortSignal): Promise<Comparison> {
  const readDiff = async (name: string): Promise<string> => {
    const change = changes.find(change => change.name === name);
    if (!change) throw new Error('Unknown change in advisory comparison');
    if (!change.files.source.length) return '';
    return tools.hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color',
      '--no-renames', '--unified=0', change.parent, change.commit, '--', ...change.files.source]);
  };
  try {
    const matches = await tools.crew.matchAdvisory(advisory, changes.map(change => ({ name: change.name,
      title: change.title, date: change.date, files: change.files.source })), readDiff, signal ? { signal } : {});
    return { names: [...new Set(matches.map(match => match.name))], unchecked: null };
  } catch (error) {
    signal?.throwIfAborted();
    if (!(error instanceof BadAdvisoryAnswer)) throw error;
    return { names: [], unchecked: advisory.ghsa_id };
  }
}

function matchedChanges(input: Input, results: Record<string, import('../durable/index.js').Json>): Change[] {
  const ids = new Map<string, string[]>();
  for (const advisory of input.advisories) {
    const comparison = value<Comparison>(results[advisory.ghsa_id]);
    for (const name of comparison.names) ids.set(name, [...ids.get(name) ?? [], advisory.ghsa_id]);
  }
  const changes = input.changes.map(change => change.flaw !== null || !ids.has(change.name) ? change
    : { ...change, flaw: ids.get(change.name)?.join(' or ') ?? null, flawFrom: 'crew' as const });
  const dated = dateFlaws(changes, input.advisories);
  return changes.map(change => dated.has(change.name) ? { ...change, flaw: dated.get(change.name) ?? null, flawFrom: 'date' } : change);
}

function finish(tools: Tools, shift: string, item: WorkItem, input: Input, results: Record<string, import('../durable/index.js').Json>): void {
  const ledger = tools.durable.ledger;
  const staged = matchedChanges(input, results).map(change => {
    const current = ledger.requireItem(`${shift}/${change.name}`);
    const stored = payload(current);
    return { current, payload: { ...stored, advisoriesPending: false,
      change: current.closed !== null || stored.change.flaw !== null ? stored.change
        : { ...stored.change, flaw: change.flaw, flawFrom: change.flawFrom } } };
  });
  const updates = staged.filter(entry => entry.current.closed === null)
    .map(entry => ({ key: entry.current.key, payload: json(entry.payload) }));
  const events: EventInput[] = input.advisories.filter(advisory => value<Comparison>(results[advisory.ghsa_id]).unchecked)
    .map(advisory => ({ shift, item: item.key, kind: 'advisory-unchecked', level: 'WARN',
      message: `${advisory.ghsa_id} could not be compared with the changes`, data: { id: advisory.ghsa_id } }));
  const changes = staged.map(entry => entry.payload.change);
  const count = (from: Change['flawFrom']): number => changes.filter(change => change.flaw !== null && change.flawFrom === from).length;
  events.push({ shift, item: item.key, kind: 'advisories-complete', level: 'INFO', data: { word: 'ADVISORY' },
    message: `${countText(input.advisories.length, 'published advisory', 'published advisories')} compared with ${countText(changes.length, 'change')}. ${countText(changes.filter(change => change.flaw !== null).length, 'change')} fixed one: ${countText(count('message') + count('code'), 'says so', 'say so')}, ${countText(count('crew'), 'matched by the crew', 'matched by the crew')}, ${countText(count('date'), 'by its date', 'by their dates')}.` });
  ledger.closeItem(item.key, 'not_checked', 'Published advisories compared.', undefined, { updates, events });
}

export async function compareAdvisories(tools: Tools, shift: Shift, epoch: string, listed: Change[], advisories: PublishedAdvisory[], signal?: AbortSignal): Promise<void> {
  const ledger = tools.durable.ledger;
  const changes = listed.map(change => payload(ledger.requireItem(`${shift.id}/${change.name}`)).change);
  const item = ledger.addItem({ shift: shift.id, name: `advisories-${epoch}`, title: 'Compare published security advisories',
    payload: json({ changes, advisories: recentAdvisories(advisories, changes) }) });
  if (item.closed !== null) return;
  const input = value<Input>(item.payload);
  const metered = meteredTools(tools, item.key);
  if (!input.advisories.length) { finish(tools, shift.id, item, input, {}); return; }
  const result = await tools.durable.runSteps({ item: item.key, epoch: 'advisories', ...(signal ? { signal } : {}),
    steps: input.advisories.map(advisory => ({ id: advisory.ghsa_id,
      run: async () => json(await compare(metered, advisory, input.changes, signal)) })) });
  throwIfBudgetExceeded(result);
  if (result.status === 'unavailable') throw new Unavailable(result.evidence, result.retryAfterMs);
  if (result.status !== 'succeeded') throw new Error(`Advisory comparison could not finish: ${reasonOf(result.evidence)}`);
  finish(tools, shift.id, item, input, result.results);
}
