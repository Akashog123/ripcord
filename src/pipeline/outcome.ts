import { countText } from '../durable/count.js';
import { flawSentence } from '../changes/advisories.js';
import { unfinishedReason, untouchedReason } from '../durable/untouched.js';
import type { CommitRef, Outcome } from '../report/types.js';
import type { ItemFacts } from './tools.js';
import { pullRequest } from '../changes/history.js';
import { commitLabel, givenUp } from './refusals.js';

export interface OutcomeDecision { outcome: Outcome; sentence: string; blockedBy: CommitRef[] }

export function decision(outcome: Outcome, sentence: string, blockedBy: CommitRef[] = []): OutcomeDecision {
  const plain = sentence.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replaceAll('—', ',').replaceAll(/\s+/gu, ' ').trim();
  return { outcome, sentence: plain.length <= 200 ? plain : `${plain.slice(0, 197)}...`, blockedBy };
}

function openRequest(pull: { state: string }): boolean { return pull.state === 'OPEN'; }

function checked(facts: ItemFacts): boolean {
  return facts.status === 'verified' && facts.writtenByTirion && facts.final !== null
    && facts.trace !== null && facts.trace.left.length === 0 && facts.trace.untraceable.length === 0
    && facts.witness !== null && facts.witness.damage.length === 0 && facts.witness.checks.length === 0
    && facts.inspection !== null && facts.inspection.sawWholeDiff
    && ['no_objection', 'unproven_objection', 'ignored'].includes(facts.inspection.verdict)
    && facts.pull !== null && openRequest(facts.pull) && facts.pull.headRefOid === facts.final
    && facts.gate !== null && facts.gate.commit === facts.final && facts.gate.gate.status === 'OK';
}

function tested(facts: ItemFacts): OutcomeDecision | null {
  if (!checked(facts)) return null;
  const witness = facts.witness;
  if (!witness) return null;
  if (witness.verdict === 'exact' && witness.noticedCount > 0 && !facts.pull?.isDraft) {
    if (facts.canary === 'unknown') return decision('not_checked', 'SonarQube never judged the planted bug this night, so nothing is called ready.');
    if (facts.canary !== 'rejected') return decision('not_checked', 'SonarQube did not reject the canary, so this shift cannot mark a rollback ready.');
    const count = witness.noticedCount;
    const others = witness.same;
    return decision('ready', `Tested rollback. ${countText(count, 'test notices', 'tests notice', value => value.toLocaleString('en-US'))} it, the other ${countText(others, 'gives', 'give', value => value.toLocaleString('en-US'))} the same result as today.`);
  }
  if (witness.verdict === 'silent' && witness.noticedCount === 0 && facts.trace?.sameAsGit === true) {
    return decision('unwitnessed', 'Rollback, but no test shows a difference. It is identical to Git’s undo.');
  }
  return null;
}

function laterChanges(facts: ItemFacts): CommitRef[] {
  const witness = facts.witness;
  if (facts.lastStep !== 'suite' || witness?.verdict !== 'tangled' || !witness.damage.length || witness.checks.length) return [];
  if (witness.damage.some(damage => damage.age !== 'later' || !damage.commit || !damage.title)) return [];
  const changes = new Map<string, CommitRef>();
  for (const damage of witness.damage) {
    if (damage.commit && damage.title) changes.set(damage.commit, { commit: damage.commit, title: damage.title, pr: pullRequest(damage.title) });
  }
  return [...changes.values()].sort((a, b) => a.commit.localeCompare(b.commit));
}

function sonarFlaw(facts: ItemFacts): boolean {
  return facts.gate !== null && facts.final !== null && facts.gate.commit === facts.final
    && facts.gate.issues.some(issue => ['BUG', 'VULNERABILITY'].includes(issue.type ?? '')
      || ['RELIABILITY', 'SECURITY'].includes(issue.quality ?? '')
      || issue.impacts?.some(impact => ['RELIABILITY', 'SECURITY'].includes(impact.softwareQuality)));
}

export function nothingToUndo(undo: ItemFacts['undo']): boolean {
  return undo?.state === 'gone' && !undo.disputed?.length;
}

function notChecked(facts: ItemFacts): OutcomeDecision | null {
  if (facts.change.packages) return decision('not_checked', 'Not checked: this undo changes installed packages.');
  if (facts.status === 'unavailable' || facts.unavailable !== null) return decision('not_checked', `Not checked: ${facts.unavailable ?? 'a service is still unavailable'}.`);
  if (facts.gate?.gate.status === 'NONE' && facts.gate.commit === facts.final) return decision('not_checked', 'Not checked: SonarQube has no computed quality gate for this commit.');
  if (facts.status === 'poisoned') return decision('not_checked', 'Not checked: a step crashed five times.');
  if (nothingToUndo(facts.undo)) return decision('not_checked', 'Nothing of the change is left on main.');
  if (facts.budgetExceeded) return decision('not_checked', 'The money left for this night does not pay for another attempt.');
  if (facts.ended && facts.status === 'pending') {
    const started = facts.started ?? (facts.attempts.length > 0 || facts.lastStep !== null || facts.writtenByTirion);
    return decision('not_checked', started ? unfinishedReason : untouchedReason);
  }
  return null;
}

export function decideOutcome(facts: ItemFacts): OutcomeDecision {
  const stopped = notChecked(facts);
  if (stopped) return stopped;
  if (facts.flaw !== null || facts.change.flaw !== null) return decision('brings_back', flawSentence(facts.change.flawFrom));
  const result = tested(facts);
  if (result) return result;
  const blockedBy = laterChanges(facts);
  if (blockedBy.length) {
    const names = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' })
      .format(blockedBy.slice(0, 3).map(change => commitLabel(change.commit, change.title))).replace(', and ', ' and ');
    const more = blockedBy.length > 3 ? ` and ${String(blockedBy.length - 3)} more` : '';
    return decision('tangled', `Undo ${names}${more} first: ${blockedBy.length === 1 ? 'its' : 'their'} tests fail without this change.`, blockedBy);
  }
  if (sonarFlaw(facts)) return decision('brings_back', 'Do not undo: SonarQube reports a bug or vulnerability in the last attempt.');
  if (facts.witness?.verdict === 'silent' && facts.trace?.sameAsGit == null) {
    return decision('gave_up', 'No test notices this undo, and Git has no answer to compare it with.');
  }
  return decision('gave_up', givenUp(facts));
}
