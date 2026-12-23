import { currentFiles } from './paths.js';
import { closedPullReason, isPullChangedReason, PullChanged } from './sonar-analysis.js';
import { isCrewCapReason } from '../durable/crew-cap.js';
export { PullChanged } from './sonar-analysis.js';
import { UnfinishedTirion, unfinishedTirion } from './unfinished-runs.js';
import { BudgetExceeded, Unavailable, Verdict, type Step, type WorkItem } from '../durable/index.js';
import type { Hub, Folder } from '../git/hub.js';
import { SnapshotRefused } from '../git/hub.js';
import { GitError } from '../git/git.js';
import { meteredTools, withAttemptReservation } from './meter.js';
import { refusalDescription, sameRefusal } from './refusals.js';
import { decision, decideOutcome, nothingToUndo, type OutcomeDecision } from './outcome.js';
import * as defaults from './steps.js';
import type { Steps } from './steps.js';
import { applyAttemptStatus, contextFor, evidenceName, factsFor, json, payload, reasonOf, recordedAttempts, throwIfBudgetExceeded, value } from './state.js';
import { changeLabel, pullRequestTitle, stepLine } from './texts.js';
import { branchName, closingEpoch, keptName } from './names.js';
import { waitingForCanary } from './canary-retry.js';
import { closureEvent } from './closure-event.js';
import { closeFolders, evidence } from './step-support.js';
import { suiteFailure } from './step-text.js';
import type { ItemFacts, PipelineContext, Tools } from './tools.js';

export type { Steps } from './steps.js';
export interface UndoChangeOptions {
  item: WorkItem; tools: Tools; steps?: Steps; signal?: AbortSignal; canary?: ItemFacts['canary']; probeOnly?: boolean;
}
export interface ChangeResult {
  status: 'closed' | 'postponed' | 'probed'; facts: ItemFacts; decision: OutcomeDecision | null;
}
function trackedTools(tools: Tools, folders: Set<Folder>): Tools {
  const hub = new Proxy(tools.hub, { get(target, key) {
    if (key === 'folder') return async (...args: Parameters<Hub['folder']>) => {
      const folder = await target.folder(...args); folders.add(folder); return folder;
    };
    const member: unknown = Reflect.get(target, key);
    return typeof member === 'function' ? member.bind(target) as unknown : member;
  } });
  return { ...tools, hub, workspace: { ...tools.workspace, hub,
    prepare: tools.workspace.prepare.bind(tools.workspace), sweep: tools.workspace.sweep.bind(tools.workspace) } };
}
function timedSteps(context: PipelineContext, steps: readonly Step[], attempt: number): Step[] {
  return steps.map(step => ({ ...step, run: async (prior, signal) => {
    const started = context.tools.clock.now().getTime();
    try {
      const result = await step.run(prior, signal);
      emitStep(context, step.id, attempt, started, result);
      return result;
    } catch (error) {
      emitStep(context, step.id, attempt, started, null, error);
      if (error instanceof GitError) await gitEvidence(context, step.id, error);
      if (error instanceof PullChanged) throw new Unavailable(error.message);
      if (error instanceof SnapshotRefused) throw new Verdict({ reason: error.message, step: step.id });
      throw error;
    }
  } }));
}
async function gitEvidence(context: PipelineContext, step: string, error: GitError): Promise<void> {
  try {
    await evidence(context, `${step}-git-${context.tools.randomId()}`, {
      command: error.command, stderr: error.stderr, exitCode: error.exitCode, timedOut: error.timedOut, aborted: error.aborted,
    });
  } catch (failure) {
    context.tools.durable.ledger.appendEvent({ shift: context.shift.id, item: context.item.key, level: 'WARN', kind: 'git-evidence-failed',
      message: context.tools.redact(`Git evidence could not be saved: ${failure instanceof Error ? failure.message : String(failure)}`),
      data: { step } });
  }
}
function failureReason(error: unknown): string {
  if (error instanceof Verdict) return reasonOf(error.evidence);
  return error instanceof Error ? error.message : 'The step returned an unexpected error';
}
function emitStep(context: PipelineContext, step: string, attempt: number, started: number, result: unknown, error?: unknown): void {
  const seconds = Math.max(0, (context.tools.clock.now().getTime() - started) / 1000);
  if (attempt === 0 && (step === 'revert' || (step === 'witness' && result === null && error === undefined))) return;
  let refusal: string | undefined;
  if (error instanceof Verdict) {
    refusal = attempt === 0 ? preparationReason(error.evidence, context.tools.redact) : refusalDescription(step, error.evidence);
  }
  const completedSuite = step === 'suite' && error instanceof Verdict ? suiteFailure(error.evidence, seconds) : undefined;
  const detail = error === undefined ? { seconds, result } : { seconds, error: failureReason(error) };
  let message = stepLine(context.change, step, attempt, context.shift.mode === 'drill', detail);
  if (completedSuite) message = `${changeLabel(context.change)} attempt ${String(attempt)}: ${completedSuite}`;
  if (refusal && !completedSuite?.includes('Failed checks:')) message = `${changeLabel(context.change)}${attempt === 0 ? ' probe' : ' attempt ' + String(attempt)}: ${refusal.replace(/\.$/u, '')}.`;
  context.tools.durable.ledger.appendEvent({ shift: context.shift.id, item: context.item.key,
    level: error === undefined || error instanceof Verdict || error instanceof SnapshotRefused ? 'INFO' : 'WARN', kind: 'step-result',
    data: { step, attempt, seconds, ok: error === undefined },
    message });
}
type ItemContext = Pick<PipelineContext, 'tools' | 'item' | 'shift' | 'change'>;
export async function postpone(context: ItemContext, evidence: string, retryAfterMs?: number): Promise<ChangeResult> {
  const { tools, item } = context;
  const count = tools.durable.ledger.eventCount(item.key, 'postponed');
  const backoff = Math.min(1_800_000, tools.config.pollCooldownSeconds * 1000 * 2 ** Math.min(count, 12));
  const pause = Math.max(backoff, retryAfterMs ?? 0) + Math.floor(Math.random() * 1000);
  const until = new Date(tools.clock.now().getTime() + pause);
  tools.durable.ledger.postpone(item.key, until, evidence);
  const overloaded = /overload/iu.test(evidence);
  const message = overloaded ? `The model server is overloaded. ${changeLabel(context.change)} waits ${String(Math.ceil(pause / 60_000))} min.`
    : `${changeLabel(context.change)} waits ${String(Math.ceil(pause / 60_000))} min: ${evidence}.`;
  tools.durable.ledger.appendEvent({ shift: item.shift, item: item.key, level: 'WARN', kind: 'postponed', message,
    data: { until: until.toISOString(), retryAfterMs: retryAfterMs ?? null } });
  const facts = await factsFor(context, 'unknown');
  facts.status = 'unavailable'; facts.unavailable = evidence;
  return { status: 'postponed', facts, decision: null };
}
async function rememberLesson(context: ItemContext, facts: ItemFacts): Promise<void> {
  if (facts.status !== 'verified' || facts.attempts.length < 2) return;
  const shorten = (text: string, limit: number): string => {
    if (text.length <= limit) return text;
    const prefix = text.slice(0, limit - 4);
    const boundary = prefix.lastIndexOf(' ');
    return (boundary < 0 ? prefix : prefix.slice(0, boundary)).trimEnd() + ' ...';
  };
  const before = facts.attempts.at(-2);
  const refusal = refusalDescription(before?.step ?? '', before?.evidence) ?? before?.why ?? 'required checks failed';
  if (isCrewCapReason(refusal)) return;
  const words = (facts.attempts.at(-1)?.rewrite?.words || 'All required checks passed.').replace(/\s+/gu, ' ').trim();
  const sentences = words.split(/(?<=[.!?]) /u).filter(sentence => /[.!?]$/u.test(sentence));
  let worked = '';
  for (const sentence of sentences) {
    const next = (worked + ' ' + sentence.trim()).trim();
    if (next.length > 240) break;
    worked = next;
  }
  worked ||= shorten(sentences[0]?.trim() ?? words + ' ...', 240);
  const reason = shorten(refusal.replace(/\s+/gu, ' ').trim().replace(/[.!?]$/u, ''), 400 - worked.length - 'Refused: . What worked: '.length);
  const stop = /[.!?]$/u.test(reason) ? '' : '.';
  await context.tools.lessons.remember({ key: context.item.key, files: (await currentFiles({ ...context, base: payload(context.item).base })).source,
    text: `Refused: ${reason}${stop} What worked: ${worked}` });
}
function recordedClosure(item: WorkItem, decision: OutcomeDecision): OutcomeDecision {
  const outcome = item.outcome;
  switch (outcome) {
    case 'ready': case 'unwitnessed': case 'tangled': case 'brings_back': case 'gave_up': case 'not_checked':
      return { ...decision, outcome, sentence: item.reason ?? decision.sentence };
    default: throw new Error('Closed change has no recognized outcome');
  }
}
export async function closeChange(context: ItemContext, facts: ItemFacts, decision = decideOutcome(facts), signal?: AbortSignal): Promise<ChangeResult> {
  const { tools, item } = context;
  const recorded = tools.durable.ledger.requireItem(item.key);
  if (recorded.closed !== null) return { status: 'closed', facts, decision: recordedClosure(recorded, decision) };
  let final = decision;
  try {
  if (decision.outcome === 'ready') final = await finishPull(context, decision, facts);
  const saved = await tools.durable.runSteps({ item: item.key, epoch: closingEpoch(decision.outcome), ...(signal ? { signal } : {}), steps: [
    { id: 'pull', run: async () => {
      if (decision.outcome !== 'ready') final = await closingPull(context, decision, facts);
      return json(final);
    } }, { id: 'facts', run: async () => {
    try { await rememberLesson(context, facts); }
    catch (error) { tools.durable.ledger.appendEvent({ shift: item.shift, item: item.key, kind: 'lesson-save-failed', level: 'WARN',
      message: `Lesson could not be saved: ${error instanceof Error ? error.message : String(error)}` }); }
    return { path: await tools.evidence.write(evidenceName(item.shift, item.name, 'facts'), json(facts)) };
  } }] });
  throwIfBudgetExceeded(saved);
  if (saved.status === 'unavailable') throw new Unavailable(saved.evidence, saved.retryAfterMs);
  if (saved.status !== 'succeeded') throw new Error(`Could not save the change's final evidence: ${saved.status}: ${reasonOf(saved.evidence)}`);
  if (saved.results.pull) final = value<OutcomeDecision>(saved.results.pull);
  return recordClosure(context, facts, final);
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof Unavailable && !isPullChangedReason(error.message)) return postpone(context, error.message, error.retryAfterMs);
    return fallbackClosure(context, facts, final, error instanceof Unavailable ? new PullChanged(error.message) : error);
  }
}
export async function fallbackClosure(context: ItemContext, facts: ItemFacts, decision: OutcomeDecision, error: unknown): Promise<ChangeResult> {
  if (error instanceof PullChanged) {
    const final: OutcomeDecision = { outcome: 'not_checked', sentence: error.message, blockedBy: [] };
    try { await context.tools.evidence.write(evidenceName(context.item.shift, context.item.name, 'facts'), json(facts)); }
    catch (failure) { return fallbackClosure(context, facts, final, failure); }
    return recordClosure(context, facts, final);
  }
  const pull = facts.pull;
  const reference = pull ? `Pull request #${String(pull.number)} (${pull.url})` : `The pull request for branch ${branchName(context.change.commit)}`;
  const warning = context.tools.redact(`${mergeWasSeen(decision) ? '' : reference + ' may still be open. '}Final evidence or pull request update failed: ${error instanceof Error ? error.message : String(error)}.`);
  context.tools.durable.ledger.appendEvent({ shift: context.shift.id, item: context.item.key, kind: 'closure-failed', level: 'WARN', message: warning });
  const final: OutcomeDecision = { ...decision, outcome: decision.outcome === 'ready' ? 'not_checked' : decision.outcome,
    sentence: `${decision.outcome === 'ready' ? 'Not checked: final evidence or pull request update failed.' : decision.sentence} ${warning}` };
  return recordClosure(context, facts, final);
}
export function recordClosure(context: ItemContext, facts: ItemFacts, decision: OutcomeDecision): ChangeResult {
  const { tools, item } = context;
  tools.durable.ledger.closeItem(item.key, decision.outcome, decision.sentence,
    closureEvent(context.change, decision, context.shift.mode === 'drill', facts.pull?.url));
  return { status: 'closed', facts, decision };
}

async function confirmReadyPull(context: ItemContext, facts: ItemFacts): Promise<void> {
  const { tools } = context;
  if (!facts.pull || !facts.final) throw new PullChanged('The verified pull request is missing');
  try {
    const pull = tools.github.pullRequest ? await tools.github.pullRequest(facts.pull.number)
      : await tools.github.reopenPullRequest(facts.pull.number, facts.final);
    if (pull.state === 'MERGED') throw new PullChanged(`Not checked: a person merged pull request #${String(pull.number)} during the night.`);
    if (pull.headRefOid !== facts.final || pull.headRefName !== facts.pull.headRefName || pull.baseRefName !== tools.target.baseBranch || pull.isCrossRepository) {
      throw new PullChanged(`Not checked: a person changed the branch of pull request #${String(pull.number)} during the night.`);
    }
    if (pull.state === 'CLOSED') {
      try { await tools.github.reopenPullRequest(pull.number, facts.final); }
      catch (error) {
        if (error instanceof Unavailable) throw error;
        throw new PullChanged(closedPullReason);
      }
    }
  } catch (error) {
    if (error instanceof PullChanged) throw error;
    throw new Unavailable(tools.redact(error instanceof Error ? error.message : String(error)));
  }
}
async function closingPull(context: ItemContext, decision: OutcomeDecision, facts: ItemFacts): Promise<OutcomeDecision> {
  try { return await finishPull(context, decision, facts); }
  catch (error) {
    if (error instanceof PullChanged) throw new Unavailable(error.message);
    throw error;
  }
}
class KnownFlawPullChanged extends Error {
  readonly number: number;
  readonly state: 'CLOSED' | 'MERGED';
  constructor(number: number, state: 'CLOSED' | 'MERGED') {
    super(`Known-flaw pull request #${String(number)} is ${state}`);
    this.number = number;
    this.state = state;
  }
}
async function checkClosedPull(tools: Tools, number: number, decision: OutcomeDecision): Promise<boolean> {
  const pull = await tools.github.pullRequest?.(number);
  if (decision.outcome === 'brings_back' && (pull?.state === 'CLOSED' || pull?.state === 'MERGED')) {
    throw new KnownFlawPullChanged(number, pull.state);
  }
  if (decision.outcome !== 'unwitnessed') return pull?.state === 'MERGED';
  if (pull?.state === 'MERGED') throw new PullChanged(`Not checked: a person merged pull request #${String(number)} during the night.`);
  if (pull?.state === 'CLOSED') throw new PullChanged(`Not checked: a person closed pull request #${String(number)} during the night.`);
  return false;
}
async function lastPublishedPull(context: ItemContext): Promise<ItemFacts['pull']> {
  const records = await context.tools.durable.journal.list({ taskId: context.item.key });
  const result = records.filter(row => row.status === 'succeeded' && row.stepId === 'publish' && /^prove-\d+$/u.test(row.epochId))
    .sort((a, b) => Number(a.epochId.slice(6)) - Number(b.epochId.slice(6))).at(-1)?.result;
  if (!result) return null;
  return value<{ pull?: ItemFacts['pull'] }>(result).pull ?? value<NonNullable<ItemFacts['pull']>>(result);
}
async function closingRequest(context: ItemContext, decision: OutcomeDecision, stored: ItemFacts['pull']) {
  const { tools, change } = context;
  const pulls = await tools.github.openPullRequests();
  const merged = stored && !pulls.some(pull => pull.number === stored.number)
    && await checkClosedPull(tools, stored.number, decision) ? stored.number : null;
  const pull = pulls.find(pull => pull.headRefName === branchName(change.commit)
    && pull.baseRefName === tools.target.baseBranch && !pull.isCrossRepository);
  return { pull, merged };
}
export function mergeWasSeen(decision: OutcomeDecision): boolean {
  return /\ba person merged pull request #\d+\b/iu.test(decision.sentence);
}
function personMerged(decision: OutcomeDecision, number: number, action: 'merged' | 'closed' = 'merged'): OutcomeDecision {
  const note = `A person ${action} pull request #${String(number)} during the night.`;
  return { ...decision, sentence: decision.sentence.endsWith(note) ? decision.sentence : `${decision.sentence} ${note}` };
}
export async function finishPull(context: ItemContext, decision: OutcomeDecision, facts?: ItemFacts): Promise<OutcomeDecision> {
  try { return await updateClosingPull(context, decision, facts); }
  catch (error) {
    if (error instanceof KnownFlawPullChanged) return personMerged(decision, error.number, error.state === 'MERGED' ? 'merged' : 'closed');
    throw error;
  }
}
async function updateClosingPull(context: ItemContext, decision: OutcomeDecision, facts?: ItemFacts): Promise<OutcomeDecision> {
  if (decision.outcome === 'ready') {
    await confirmReadyPull(context, facts ?? await factsFor(context, 'unknown'));
    return decision;
  }
  const { tools, change } = context;
  const finals: string[] = facts?.final ? [facts.final] : [];
  const attempts = [...recordedAttempts(await tools.durable.journal.list({ taskId: context.item.key })),
    ...Array.from({ length: tools.config.maxAttemptsPerChange }, (_, index) => index + 1)];
  for (const attempt of new Set([...attempts, ...(facts?.attempts.map(entry => entry.number) ?? [])])) {
    const commit = await tools.hub.kept(keptName(context.shift.id, change.commit, 'final', attempt));
    if (commit) finals.push(commit);
  }
  const keepDraft = ['unwitnessed', 'brings_back'].includes(decision.outcome);
  const stored = facts?.pull ?? await lastPublishedPull(context);
  if (!finals.length && !stored) return decision;
  const { pull, merged } = await closingRequest(context, decision, stored);
  if (merged !== null) return personMerged(decision, merged);
  if (!pull || !finals.includes(pull.headRefOid)) return decision;
  if (keepDraft) {
    if (!pull.isDraft) await tools.github.ensurePullRequest({ branch: pull.headRefName, base: pull.baseRefName,
      head: pull.headRefOid, draft: true, title: pullRequestTitle(change), body: `${decision.sentence}\n\n${pull.body ?? ''}`,
      beforeCreate: async () => {
        await checkClosedPull(tools, pull.number, decision);
        throw new PullChanged(`Not checked: a person closed pull request #${String(pull.number)} during the night.`);
      } });
    return decision;
  }
  const state = await tools.github.closePullRequest(pull.number, `Ripcord closed this: ${decision.sentence}`);
  return state === 'MERGED' ? personMerged(decision, pull.number) : decision;
}
function preparationFiles(data: { file?: unknown; files?: unknown; facts?: unknown }): string {
  const listed: unknown = data.files ?? value<{ files?: unknown }>(data.facts ?? {}).files;
  const files = Array.isArray(listed) ? listed.filter((file: unknown): file is string => typeof file === 'string') : [];
  if (!files.length && typeof data.file === 'string') files.push(data.file);
  if (!files.length) return '';
  const more = files.length > 1 ? ` and ${String(files.length - 1)} more` : '';
  return ` (${files[0] ?? ''}${more})`;
}
function shortPreparationQuote(reason: string): string {
  return reason.replace(/"([\s\S]*)"/u, (_match: string, quote: string) => {
    const room = Math.max(12, Math.min(60, 200 - 'Not checked: '.length - 1 - (reason.length - quote.length)));
    if (quote.length <= room) return `"${quote}"`;
    let short = '';
    for (const character of quote) {
      if (short.length + character.length > room - 3) break;
      short += character;
    }
    return `"${short}..."`;
  });
}
function preparationReason(evidence: unknown, redact: Tools['redact']): string {
  const data = value<{ problems?: unknown; file?: unknown; files?: unknown; facts?: unknown }>(evidence ?? {});
  const first: unknown = Array.isArray(data.problems) ? data.problems[0] : undefined;
  const reason = typeof first === 'string' ? first : reasonOf(evidence);
  const description = reason === 'Candidate and final differ outside the change test files'
    ? "Git's undo and the prepared tests do not agree about a file outside the tests of this change" : reason;
  const files = typeof first === 'string' ? '' : preparationFiles(data);
  return shortPreparationQuote(redact(`${description.replace(/\.$/u, '')}${files}`));
}
function preparationRefusal(facts: ItemFacts, evidence: unknown, redact: Tools['redact']): OutcomeDecision {
  if (facts.flaw !== null || facts.change.flaw !== null) return decideOutcome(facts);
  return decision('not_checked', `Not checked: ${preparationReason(evidence, redact)}.`);
}
async function execute(context: PipelineContext, options: UndoChangeOptions): Promise<ChangeResult> {
  const { tools, item } = context;
  const steps = options.steps ?? defaults;
  const canary = options.canary ?? 'unknown';
  if (context.change.packages) return closeChange(context, await factsFor(context, canary), undefined, context.signal);
  const probe = await tools.durable.runSteps({ item: item.key, epoch: 'probe',
    steps: timedSteps(context, steps.probeSteps(context).filter(step => !options.probeOnly || step.id === 'revert'), 0), ...(context.signal ? { signal: context.signal } : {}) });
  throwIfBudgetExceeded(probe);
  if (probe.status === 'unavailable') return postpone(context, probe.evidence, probe.retryAfterMs);
  let facts = await factsFor(context, canary);
  if (probe.status === 'failed') {
    return closeChange(context, facts, preparationRefusal(facts, probe.evidence, tools.redact), context.signal);
  }
  if (probe.status !== 'succeeded' || nothingToUndo(facts.undo)) {
    facts.status = probe.status === 'poisoned' ? 'poisoned' : 'exhausted';
    return closeChange(context, facts, undefined, context.signal);
  }
  if (options.probeOnly) return { status: 'probed', facts, decision: null };
  const result = await attemptsFor(context, steps, canary);
  throwIfBudgetExceeded(result);
  if (result.status === 'unavailable') {
    const unfinished = unfinishedTirion(tools, item.key, reasonOf(result.evidence));
    if (unfinished) throw unfinished;
    const reason = reasonOf(result.evidence);
    if (isPullChangedReason(reason)) {
      return fallbackClosure(context, await factsFor(context, canary), { outcome: 'not_checked', sentence: reason, blockedBy: [] }, new PullChanged(reason));
    }
    return postpone(context, reason, result.retryAfterMs);
  }
  facts = await factsFor(context, canary);
  applyAttemptStatus(facts, result);
  if (facts.status === 'verified' && canary === 'unknown') return postpone(context, waitingForCanary);
  return closeChange(context, facts, undefined, context.signal);
}
async function attemptsFor(context: PipelineContext, steps: Steps, canary: ItemFacts['canary']) {
  const { tools, item } = context;
  let result: Awaited<ReturnType<Tools['durable']['runAttempts']>> = { status: 'exhausted', attempts: 0, evidence: null, results: {} };
  const stored = await factsFor(context, canary);
  if (stored.status === 'verified') return { ...result, status: 'verified' as const, attempts: stored.attempts.length };
  const unfinished = stored.attempts.findLast(attempt => attempt.result === 'stopped')?.number ?? 0;
  for (let limit = 1; limit <= Math.max(tools.config.maxAttemptsPerChange, unfinished); limit++) {
    const facts = await factsFor(context, canary);
    if (facts.unavailable !== null) return { ...result, evidence: facts.lastEvidence };
    if (sameRefusal(facts.attempts)) return { ...result, evidence: facts.lastEvidence };
    const failed = facts.attempts.filter(attempt => attempt.result === 'failed').length;
    if (limit <= failed) continue;
    result = await withAttemptReservation(tools, item.key, limit, () => tools.durable.runAttempts({ item: item.key, max: limit,
      ...(context.signal ? { signal: context.signal } : {}),
      write: (attempt, feedback) => {
        const current = { ...context, attempt, feedback };
        return timedSteps(current, steps.writeSteps(current, attempt), attempt);
      },
      prove: (attempt, written) => timedSteps(context, steps.proveSteps(context, attempt, written), attempt) }));
    if (result.status !== 'exhausted') return result;
  }
  return result;
}
async function recoverChange(context: ItemContext, options: UndoChangeOptions, error: unknown): Promise<ChangeResult> {
  options.signal?.throwIfAborted();
  if (error instanceof BudgetExceeded) {
    const facts = await factsFor(context, options.canary ?? 'unknown');
    facts.budgetExceeded = true;
    return closeChange(context, facts, undefined, options.signal);
  }
  const reason = error instanceof Error ? error.message : String(error);
  const unfinished = error instanceof UnfinishedTirion ? error : unfinishedTirion(context.tools, options.item.key, reason);
  if (unfinished) {
    const facts = await factsFor(context, options.canary ?? 'unknown');
    facts.status = 'unavailable'; facts.unavailable = unfinished.message;
    return closeChange(context, facts, { outcome: 'not_checked', sentence: unfinished.message, blockedBy: [] }, options.signal);
  }
  if (error instanceof Unavailable) return postpone(context, error.message, error.retryAfterMs);
  throw error;
}
export async function undoChange(options: UndoChangeOptions): Promise<ChangeResult> {
  options = { ...options, item: options.probeOnly ? options.tools.durable.ledger.requireItem(options.item.key)
    : options.tools.durable.ledger.takeItem(options.item.key) };
  const folders = new Set<Folder>();
  const tools = trackedTools(meteredTools(options.tools, options.item.key), folders);
  const context = { item: options.item, tools, shift: tools.durable.ledger.requireShift(options.item.shift), change: payload(options.item).change };
  try {
    return await execute(await contextFor(options.item, tools, options.signal), options);
  } catch (error) {
    return await recoverChange(context, options, error);
  } finally { await closeFolders(tools, options.item, folders); }
}
