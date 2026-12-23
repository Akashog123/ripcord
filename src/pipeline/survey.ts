import { compareAdvisories } from './advisories.js';
import type { PublishedAdvisory } from '../github/github.js';
import { countText } from '../durable/count.js';
import { BudgetExceeded, Unavailable, type Shift, type WorkItem } from '../durable/index.js';
import type { RankInput } from '../crew/types.js';
import { undoChange } from './change.js';
import { initialSurvey } from './epochs.js';
import { baselineLine, summary, surveyLine } from './log.js';
import { closureEvent } from './closure-event.js';
import { meteredTools } from './meter.js';
import { contextFor, crashReason, evidenceName, factsFor, json, payload, reasonOf, throwIfBudgetExceeded, value } from './state.js';
import type { Steps } from './steps.js';
import type { Change, ItemFacts, Tools } from './tools.js';

export interface Survey { base: string; baseline: string; changes: Change[]; excluded: Record<string, number>; advisories: PublishedAdvisory[] }
async function comparedSurvey(tools: Tools, shift: Shift, epoch: string,
  result: Omit<Survey, 'advisories'> & { advisories?: PublishedAdvisory[] }, signal?: AbortSignal): Promise<Survey> {
  const advisories = result.advisories ?? await tools.github.securityAdvisories(tools.target.advisoriesFrom ?? tools.target.repo);
  await compareAdvisories(tools, shift, epoch, result.changes, advisories, signal);
  return { ...result, advisories, changes: result.changes.map(change => {
    const { flaw, flawFrom } = payload(tools.durable.ledger.requireItem(`${shift.id}/${change.name}`)).change;
    return { ...change, flaw, flawFrom };
  }) };
}
export function changeItems(tools: Tools, shift: string, open = false): WorkItem[] {
  const ledger = tools.durable.ledger;
  return (open ? ledger.openItems(shift) : ledger.items(shift)).filter(item => /^c-[a-f\d]{10}$/u.test(item.name));
}
function warning(tools: Tools, shift: string, text: string): void {
  tools.durable.ledger.appendEvent({ shift, level: 'WARN', kind: 'survey-warning', message: text });
}
async function fetchBase(tools: Tools, shift: string): Promise<{ base: string; tagsKnown: boolean }> {
  await tools.workspace.hub.fetch();
  let tagsKnown = true;
  if (tools.target.releasesFrom) {
    try { await tools.workspace.hub.fetchTags(tools.target.releasesFrom); }
    catch (error) {
      tagsKnown = false;
      warning(tools, shift, `Release tags could not be fetched: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { base: (await tools.hub.git.run(['rev-parse', '--verify', `refs/remotes/origin/${tools.target.baseBranch}^{commit}`])).trim(), tagsKnown };
}
export async function survey(tools: Tools, shift: Shift, epoch = 'survey', signal?: AbortSignal): Promise<Survey> {
  const item = tools.durable.ledger.addItem({ shift: shift.id, name: epoch, title: 'Survey and baseline', payload: null });
  if (item.closed !== null) return comparedSurvey(tools, shift, epoch, value<Survey>(item.payload), signal);
  const result = await tools.durable.runSteps({ item: item.key, epoch, ...(signal ? { signal } : {}), steps: [
    { id: 'fetch', run: async () => {
      const fetched = await fetchBase(tools, shift.id);
      return { ...fetched, base: initialSurvey(epoch) ? shift.baseCommit : fetched.base };
    } },
    { id: 'list', run: async prior => {
      const base = value<{ base: string }>(prior.fetch).base;
      const target = { ...tools.target }; delete target.releasesFrom;
      const listed = await tools.changes.listChanges({ hub: tools.hub, base, target, now: tools.clock.now() });
      summary(tools, shift.id, 'survey-complete', surveyLine(listed.changes.length, target.days, listed.excluded));
      const { tagsKnown } = value<{ tagsKnown: boolean }>(prior.fetch);
      return json({ ...listed, changes: listed.changes.map(change => ({ ...change, tagsKnown,
        releasedIn: tagsKnown ? change.releasedIn : 'unknown' })) });
    } },
    { id: 'advisories', run: async () => json(await tools.github.securityAdvisories(tools.target.advisoriesFrom ?? tools.target.repo)) },
    { id: 'baseline', run: async prior => {
      const base = value<{ base: string }>(prior.fetch).base;
      const prepared = await tools.workspace.prepare(base);
      const baseline = await tools.suite.measureBaseline({ hub: tools.hub, base, root: prepared.root,
        nodeModules: prepared.nodeModules, target: tools.target, ...(signal ? { signal } : {}) });
      summary(tools, shift.id, 'baseline-complete', baselineLine(baseline));
      return { path: await tools.evidence.write(evidenceName(shift.id, epoch, 'baseline'), json(baseline)) };
    } },
    { id: 'enqueue', run: prior => {
      const base = value<{ base: string }>(prior.fetch).base;
      const listed = value<{ changes: Change[]; excluded: Record<string, number> }>(prior.list);
      const baseline = value<{ path: string }>(prior.baseline).path;
      for (const change of listed.changes) {
        const added = tools.durable.ledger.addItem({ shift: shift.id, name: change.name, title: change.title,
          payload: json({ change, base, baseline, advisoriesPending: true }) });
        if (change.packages && added.closed === null) {
          const decision = { outcome: 'not_checked' as const, sentence: 'Not checked: this undo changes installed packages.', blockedBy: [] };
          tools.durable.ledger.closeItem(added.key, decision.outcome, decision.sentence, closureEvent(change, decision, shift.mode === 'drill'));
        }
      }
      const result = json({ base, baseline, ...listed, advisories: prior.advisories });
      tools.durable.ledger.updateItem(item.key, { payload: result });
      return result;
    } },
  ] });
  throwIfBudgetExceeded(result);
  if (result.status === 'unavailable') throw new Unavailable(result.evidence, result.retryAfterMs);
  if (result.status !== 'succeeded') throw new Error(`Survey could not finish: ${reasonOf(result.evidence)}`);
  tools.durable.ledger.closeItem(item.key, 'not_checked', 'Survey and baseline completed.');
  return comparedSurvey(tools, shift, epoch, value<Survey>(result.results.enqueue), signal);
}
export function mixControls(order: readonly string[], controls: ReadonlySet<string>): string[] {
  const hard = order.filter(name => !controls.has(name));
  const clean = order.filter(name => controls.has(name));
  const mixed: string[] = [];
  while (hard.length || clean.length) {
    mixed.push(...hard.splice(0, 2), ...clean.splice(0, 1));
  }
  return mixed;
}
function rankInput(facts: ItemFacts): RankInput {
  const change = facts.change;
  return { name: change.name, title: change.title, pr: change.pr, date: change.date,
    files: [...change.files.source, ...change.files.tests], probe: facts.undo?.state ?? 'conflict',
    witness: null, laterCommits: facts.trace?.dropped.length ?? 0, released: change.releasedIn === 'unknown' ? null : change.releasedIn !== null };
}
function withoutFinalStop(text: string): string {
  let result = text.trimEnd();
  while (/[.!?]/u.test(result.at(-1) ?? '')) result = result.slice(0, -1);
  return result;
}
async function rank(tools: Tools, shift: string, inputs: RankInput[], signal?: AbortSignal): Promise<string[]> {
  let ordered: string[];
  let fallback = true;
  let reasons = new Map<string, string>();
  try {
    const ranking = await tools.crew.rankChanges(inputs, signal ? { signal } : {});
    fallback = ranking.source !== 'crew';
    if (ranking.reason) warning(tools, shift, ranking.reason);
    ordered = ranking.order.map(entry => entry.name);
    reasons = new Map(ranking.order.map(entry => [entry.name, entry.why]));
  }
  catch (error) {
    signal?.throwIfAborted();
    if (error instanceof BudgetExceeded) throw error;
    warning(tools, shift, `Ranking used newest first: ${tools.redact(error instanceof Error ? error.message : String(error))}`);
    ordered = inputs.toSorted((a, b) => b.date.localeCompare(a.date)).map(entry => entry.name);
  }
  const names = new Set(inputs.map(input => input.name));
  const repaired = [...new Set(ordered.filter(name => names.has(name)))];
  repaired.push(...inputs.filter(input => !repaired.includes(input.name)).map(input => input.name));
  const mixed = mixControls(repaired, new Set(inputs.filter(input => input.probe === 'clean').map(input => input.name)));
  const first = inputs.find(input => input.name === mixed[0]);
  if (fallback) summary(tools, shift, 'ranking', 'The crew could not rank the changes. They are taken newest first.');
  else if (first) {
    const reason = reasons.get(first.name);
    const label = first.pr === null ? first.name.slice(2) : '#' + String(first.pr);
    summary(tools, shift, 'ranking', `The crew put ${label} first${reason ? ': ' + withoutFinalStop(reason) : ''}.`);
  }
  return mixed;
}
async function probeItem(tools: Tools, item: WorkItem, steps: Steps, signal?: AbortSignal): Promise<string | null> {
  try {
    const result = await undoChange({ item, tools, steps, probeOnly: true, ...(signal ? { signal } : {}) });
    if (result.facts.budgetExceeded) throw new BudgetExceeded();
    return result.facts.status === 'poisoned' ? crashReason(tools, item) : null;
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof BudgetExceeded) throw error;
    const message = tools.redact(error instanceof Error ? error.message : String(error));
    const attempts = await tools.durable.journal.list({ taskId: item.key });
    if (!attempts.some(row => /^(?:write|prove)-\d+$/u.test(row.epochId))) {
      const decision = { outcome: 'not_checked' as const, sentence: `Not checked: ${message}.`, blockedBy: [] };
      tools.durable.ledger.closeItem(item.key, decision.outcome, decision.sentence,
        closureEvent(payload(item).change, decision, tools.durable.ledger.requireShift(item.shift).mode === 'drill'));
    }
    return message;
  }
}
export function probeProgress(probes: readonly (string | undefined)[], total: number): string {
  return `${String(probes.length)} of ${String(total)} tried: Git can undo ${String(probes.filter(state => state === 'clean').length)}, ${countText(probes.filter(state => state === 'conflict').length, 'conflicts', 'conflict')}.`;
}
function probeState(undo: ItemFacts['undo']): string | undefined {
  return undo?.state === 'gone' && undo.disputed?.length ? undefined : undo?.state;
}
export async function probeAndRank(tools: Tools, shift: Shift, epoch: string, steps: Steps, signal?: AbortSignal,
  onResult?: (error: string | null) => boolean): Promise<void> {
  const items = changeItems(tools, shift.id, true).filter(item => !payload(item).advisoriesPending);
  const probes: (string | undefined)[] = [];
  let ran = 0;
  for (const item of items) {
    const starts = tools.durable.ledger.startsOf(item.key, 'probe', 'revert');
    const error = await probeItem(tools, item, steps, signal);
    if (tools.durable.ledger.startsOf(item.key, 'probe', 'revert') > starts) ran++;
    const undo = (await factsFor({ tools, item, shift, change: payload(item).change }, 'unknown')).undo;
    probes.push(probeState(undo));
    if (ran && probes.length % 25 === 0) summary(tools, shift.id, 'probe-progress', probeProgress(probes, items.length));
    if (onResult?.(error) === false) return;
  }
  if (ran) summary(tools, shift.id, 'probe-summary', `Git alone can undo ${String(probes.filter(state => state === 'clean').length)} of ${countText(items.length, 'change')}. ${countText(probes.filter(state => state === 'conflict').length, 'conflicts', 'conflict')}, ${countText(probes.filter(state => state === 'gone').length, 'has nothing left to undo', 'have nothing left to undo')}.`);
  const item = tools.durable.ledger.addItem({ shift: shift.id, name: `rank-${epoch}`, title: 'Rank changes', payload: null });
  if (item.closed !== null) return;
  const metered = meteredTools(tools, item.key);
  const result = await tools.durable.runSteps({ item: item.key, epoch: 'rank', ...(signal ? { signal } : {}), steps: [{ id: 'rank', run: async () => {
    const inputs: RankInput[] = [];
    for (const candidate of changeItems(tools, shift.id, true)) {
      if (payload(candidate).advisoriesPending) continue;
      if (!initialSurvey(epoch) && payload(candidate).base !== value<Survey>(tools.durable.ledger.requireItem(`${shift.id}/${epoch}`).payload).base) continue;
      inputs.push(rankInput(await factsFor(await contextFor(candidate, tools, signal), 'unknown')));
    }
    const order = await rank(metered, shift.id, inputs, signal);
    tools.durable.ledger.transaction(() => {
      order.forEach((name, index) => { tools.durable.ledger.updateItem(`${shift.id}/${name}`, { priority: order.length - index }); });
    });
    return json(order);
  } }] });
  throwIfBudgetExceeded(result);
  if (result.status === 'succeeded') tools.durable.ledger.closeItem(item.key, 'not_checked', 'Ranking completed.');
  else if (result.status === 'unavailable') warning(tools, shift.id, result.evidence);
}
