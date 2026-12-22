import type { WorkItem } from '../durable/ledger.js';
import type { ItemFacts } from '../pipeline/tools.js';
import { decideOutcome } from '../pipeline/outcome.js';
import { payload } from '../pipeline/state.js';
import { refusalDescription } from '../pipeline/refusals.js';
import type { Card, Outcome } from './types.js';

function tirionOf(facts: ItemFacts): Card['tirion'] {
  const runs = facts.attempts.flatMap(attempt => attempt.rewrite ? [attempt.rewrite] : []);
  if (!runs.length) return null;
  return { sessions: runs.map(run => run.sessionId), toolCalls: runs.reduce((n, run) => n + run.toolCalls, 0),
    refused: runs.reduce((n, run) => n + run.refused, 0), minutes: runs.reduce((n, run) => n + run.minutes, 0),
    micros: runs.reduce((n, run) => n + run.micros, 0), unknownCalls: 0, estimated: true, words: runs.at(-1)?.words ?? '' };
}
export function collectedCard(item: WorkItem, facts: ItemFacts): Card {
  const change = facts.change;
  const inspection = facts.inspection;
  const trace = facts.trace;
  return {
    name: item.name, title: item.title, commit: change.commit, base: payload(item).base, pr: change.pr, author: change.author, merged: change.date,
    outcome: (item.outcome ?? 'not_checked') as Outcome, sentence: (item.reason ?? 'No outcome is stored; this item is unfinished.')
      + (item.outcome === 'ready' && (!facts.final || !facts.pull) ? ' Undo is unavailable: the stored final commit or pull request is missing.' : ''),
    flaw: facts.flaw, flawFrom: change.flawFrom, releasedIn: change.releasedIn, control: facts.undo?.state === 'clean', kept: [],
    unstable: 0, notRestored: trace?.notRestored ?? [], olderLost: trace?.olderLost ?? [], outside: trace?.outside ?? [],
    gitDiff: trace?.gitDiff ?? [], git: facts.undo ? { state: facts.undo.state, conflicts: [...facts.undo.conflicts.source, ...facts.undo.conflicts.tests, ...facts.undo.conflicts.other] } : { state: 'unknown', conflicts: [] },
    attempts: facts.attempts.map(({ number, result, step, why, evidence, minutes }) => ({ number, result, step,
      why: refusalDescription(step ?? '', evidence) ?? why, minutes })),
    tirion: tirionOf(facts), trace: trace ? { left: trace.leftCount ?? trace.left.length, added: trace.added, addedCount: trace.addedCount ?? trace.added.length,
      dropped: trace.dropped.map(entry => ({ ...entry, pr: null })), sameAsGit: trace.sameAsGit } : null,
    recounted: facts.recounted ?? [], sonarReanalyses: facts.sonarReanalyses ?? 0,
    noticed: facts.witness?.noticed ?? [], noticedCount: facts.witness?.noticedCount ?? facts.witness?.noticed.length ?? 0, suite: facts.witness?.suite ?? null,
    inspector: inspection ? { withdrawn: inspection.withdrawn ?? null, verdict: inspection.verdict,
      text: inspection.text ?? inspection.reason ?? null, sawWholeDiff: inspection.sawWholeDiff } : null,
    sonar: facts.gate ? { gate: facts.gate.gate.status, newLines: facts.gate.gate.newLines,
      issues: facts.gate.issues.map(issue => ({ rule: issue.rule, message: issue.message, file: issue.file, line: issue.line ?? null })), url: '' } : null,
    blockedBy: item.outcome === 'tangled' ? decideOutcome(facts).blockedBy : [],
    pull: facts.pull ? { number: facts.pull.number, url: facts.pull.url, draft: facts.pull.isDraft } : null,
    branch: facts.pull?.headRefName ?? null, final: facts.final, lessonsUsed: facts.lessonsUsed,
    traceId: inspection?.traceId ?? null, testedAt: facts.testedAt, checkMinutes: facts.checkMinutes,
  };
}
