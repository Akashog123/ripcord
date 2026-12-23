import type { Card, Outcome, ReportFacts } from './types.js';
import { normalizeReport } from './normalize.js';

function sonarCounts(cards: Card[]) {
  let sonarRejected = 0, sonarJudged = 0, sonarUnknown = 0, sonarRepaired = 0;
  for (const card of cards) {
    const failed = card.attempts.findIndex((attempt) => attempt.step === 'sonar' && attempt.result === 'failed');
    const rejected = card.sonar?.gate === 'ERROR' || failed >= 0;
    const answered = rejected || (card.sonar !== null && card.sonar.gate !== 'NONE');
    sonarRejected += Number(rejected);
    sonarJudged += Number(answered);
    sonarUnknown += Number(!answered && (card.sonar !== null || card.attempts.some((attempt) => attempt.step === 'sonar')));
    sonarRepaired += Number(failed >= 0 && card.attempts.slice(failed + 1).some((attempt) => attempt.result === 'passed'));
  }
  return { sonarRejected, sonarJudged, sonarUnknown, sonarRepaired };
}
function comparisonCounts(cards: Card[]) {
  const controls = cards.filter((card) => card.control);
  const compared = controls.filter((card) => card.trace?.sameAsGit != null);
  const abandoned = controls.filter((card) => card.trace?.sameAsGit == null && card.outcome === 'gave_up' && card.attempts.length > 0);
  const unknown = controls.filter(card => !compared.includes(card) && !abandoned.includes(card));
  return { controlUnfinished: unknown.filter(card => card.final === null).length,
    controls: compared.length + abandoned.length, compared: compared.length,
    matches: compared.filter((card) => card.trace?.sameAsGit === true).length,
    controlUnknown: controls.length - compared.length - abandoned.length };
}
export function summarize(input: ReportFacts) {
  const facts = normalizeReport(input);
  const outcomes: Record<Outcome, number> = { ready: 0, unwitnessed: 0, tangled: 0, brings_back: 0, gave_up: 0, not_checked: 0 };
  const result = {
    canaryBlocked: facts.canary.result !== 'rejected', outcomes, total: facts.cards.length, readyBeyondGit: 0,
    ...comparisonCounts(facts.cards), ...sonarCounts(facts.cards), repaired: 0,
    pending: Math.max(0, facts.scope.taken - facts.cards.length),
    unfinished: facts.ended === null,
    attemptMinutes: 0, failedAttemptMinutes: 0, stoppedAttemptMinutes: 0, tirionMinutes: 0, unknownTirion: 0, checkMinutes: 0, unknownChecks: 0,
    workedMinutes: facts.workedMinutes, idleMinutes: facts.idleMinutes,
    restarts: facts.restarts.length, downtimeMinutes: facts.restarts.some(restart => restart.downMinutes === null) ? null : facts.restarts.reduce((n, restart) => n + (restart.downMinutes ?? 0), 0),
    outageMinutes: facts.outages.some(outage => outage.minutes === null) ? null : facts.outages.reduce((n, outage) => n + (outage.minutes ?? 0), 0),
    leftOut: Object.values(facts.scope.left).reduce((n, count) => n + count, 0),
  };
  for (const card of facts.cards) {
    outcomes[card.outcome]++;
    if (card.outcome === 'ready' && card.git.state === 'conflict') result.readyBeyondGit++;
    if (card.outcome === 'ready' && card.attempts.some((a) => a.result === 'failed') && card.attempts.at(-1)?.result === 'passed') result.repaired++;
    result.attemptMinutes += card.attempts.reduce((n, attempt) => n + attempt.minutes, 0);
    result.failedAttemptMinutes += card.attempts.filter((a) => a.result === 'failed').reduce((n, a) => n + a.minutes, 0);
    result.stoppedAttemptMinutes += card.attempts.filter((a) => a.result === 'stopped').reduce((n, a) => n + a.minutes, 0);
    result.tirionMinutes += card.tirion?.minutes ?? 0;
    result.unknownTirion += Number(card.tirion === null);
    result.checkMinutes += card.checkMinutes ?? 0;
    if (card.checkMinutes === null) result.unknownChecks++;
  }
  return result;
}
export type Summary = ReturnType<typeof summarize>;
