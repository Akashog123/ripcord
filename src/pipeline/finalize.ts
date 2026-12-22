import { Unavailable, type Shift, type WorkItem } from '../durable/index.js';
import { fallbackClosure, finishPull, mergeWasSeen, PullChanged, recordClosure } from './change.js';
import { emptyFacts, evidenceName, factsFor, json, payload } from './state.js';
import { branchName } from './names.js';
import { closureEvent } from './closure-event.js';
import type { OutcomeDecision } from './outcome.js';
import type { ItemFacts, Tools } from './tools.js';

export async function guardClosure(tools: Tools, item: WorkItem, operation: () => Promise<void>): Promise<void> {
  try { await operation(); }
  catch (error) {
    const warning = tools.redact(`The pull request for ${item.name} may still be open. Closing failed: ${error instanceof Error ? error.message : String(error)}.`);
    const change = /^c-[a-f\d]{10}$/u.test(item.name) ? payload(item).change : undefined;
    const decision = { outcome: 'not_checked' as const, sentence: warning, blockedBy: [] };
    tools.durable.ledger.closeItem(item.key, decision.outcome, warning, change
      ? closureEvent(change, decision, tools.durable.ledger.requireShift(item.shift).mode === 'drill') : undefined);
    tools.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'closure-failed', level: 'WARN', message: warning });
  }
}
export async function closingFacts(context: Parameters<typeof factsFor>[0], canary: ItemFacts['canary']): Promise<ItemFacts> {
  try { return await factsFor(context, canary); }
  catch (error) {
    const facts = emptyFacts(context.change, canary);
    facts.base = payload(context.item).base;
    facts.status = 'unavailable';
    facts.unavailable = context.tools.redact(`Final evidence could not be read: ${error instanceof Error ? error.message : String(error)}`);
    context.tools.durable.ledger.appendEvent({ shift: context.item.shift, item: context.item.key, level: 'WARN',
      kind: 'final-evidence-failed', message: facts.unavailable });
    return facts;
  }
}
export function closingWindow(tools: Tools, milliseconds = 120_000) {
  const end = tools.clock.now().getTime() + milliseconds;
  const realEnd = performance.now() + milliseconds;
  const remaining = (): number => Math.max(0, Math.min(end - tools.clock.now().getTime(), realEnd - performance.now()));
  const attempt = async <T>(operation: () => Promise<T>): Promise<T> => {
    const left = remaining();
    if (left <= 0) throw new Unavailable('The two-minute closing window is used up');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([operation(), new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { reject(new Unavailable('The two-minute closing window is used up')); }, left);
      })]);
    } finally { if (timer) clearTimeout(timer); }
  };
  return { attempt };
}
export async function closeAtEnd(context: { tools: Tools; item: WorkItem; shift: Shift; change: ItemFacts['change'] },
  facts: ItemFacts, decision: OutcomeDecision, window: ReturnType<typeof closingWindow>): Promise<void> {
  const { tools, item } = context;
  const github = { ...tools.github,
    ...(tools.github.pullRequest ? { pullRequest: (number: number) => window.attempt(() => tools.github.pullRequest ? tools.github.pullRequest(number) : Promise.reject(new Error('Missing pull request reader'))) } : {}),
    reopenPullRequest: (...args: Parameters<Tools['github']['reopenPullRequest']>) => window.attempt(() => tools.github.reopenPullRequest(...args)),
    openPullRequests: () => window.attempt(() => tools.github.openPullRequests()),
    ensurePullRequest: (...args: Parameters<Tools['github']['ensurePullRequest']>) => window.attempt(() => tools.github.ensurePullRequest(...args)),
    closePullRequest: (...args: Parameters<Tools['github']['closePullRequest']>) => window.attempt(() => tools.github.closePullRequest(...args)),
  };
  let final = decision;
  try { final = await finishPull({ ...context, tools: { ...tools, github } }, decision, facts); }
  catch (error) {
    if (error instanceof PullChanged) { await fallbackClosure(context, facts, decision, error); return; }
    const pull = facts.pull;
    const reference = pull ? `Pull request #${String(pull.number)} (${pull.url})` : `The pull request for branch ${branchName(context.change.commit)}`;
    const warning = tools.redact(`${mergeWasSeen(decision) ? 'Pull request update failed: ' : reference + ' may still be open: '}${error instanceof Error ? error.message : String(error)}.`);
    final = { ...decision, sentence: `${decision.sentence} ${warning}` };
    tools.durable.ledger.appendEvent({ shift: item.shift, item: item.key, level: 'WARN', kind: 'pull-close-failed', message: warning });
  }
  try { await tools.evidence.write(evidenceName(item.shift, item.name, 'facts'), json(facts)); }
  catch (error) {
    await fallbackClosure(context, facts, final, error);
    return;
  }
  recordClosure(context, facts, final);
}
