import { flawSentence, flawText } from '../changes/advisories.js';
import type { Card, CommitRef, ReportFacts } from './types.js';
import type { Summary } from './summarize.js';
import { changeName, knownChanges, namedText, narrative, reference } from './names.js';
import { joinText, line, linked, plainText, type Text } from './presentation.js';
import { plural } from './text.js';
import { clock, reportTimestamp } from './time.js';

export function sonarSentence(s: Summary): Text {
  let answer: Text;
  if (s.sonarRejected > 0) {
    const repaired = s.sonarRepaired === 0 ? line`.` : line`; ${s.sonarRepaired} of them passed on a later attempt.`;
    answer = line`SonarQube rejected ${plural(s.sonarRejected, 'rollback')}${repaired}`;
  } else if (s.sonarJudged > 0) answer = line`SonarQube judged ${plural(s.sonarJudged, 'rollback')} and rejected none.`;
  else if (s.sonarUnknown > 0) answer = line`SonarQube has not answered for any finished change.`;
  else answer = s.unfinished ? line`No rollback has reached SonarQube yet.` : line`No rollback reached SonarQube.`;
  const verb = s.sonarUnknown === 1 ? 'has' : 'have';
  const missing = s.sonarUnknown === 0 ? line`` : line` ${plural(s.sonarUnknown, 'change')} ${verb} no SonarQube result.`;
  return line`${answer}${missing}`;
}
export function unfinished(f: ReportFacts): Text[] {
  if (f.ended !== null) return [];
  const time = f.writtenAt === undefined ? 'an unknown time' : clock(f.writtenAt, f.utcOffsetMinutes);
  return [line`This night had not ended when this report was written, at ${time}.`];
}
function cardsForCommit(ref: CommitRef, cards: readonly Card[]): Card[] {
  return cards.filter(card => card.commit === ref.commit);
}
type SecurityFacts = { cards?: readonly Card[]; pendingCards?: readonly Card[]; repo: string };
function securityFixes(card: Card, facts: SecurityFacts): { ref: CommitRef & { lines: number }; fix: Card }[] {
  if (card.outcome !== 'ready' && card.outcome !== 'unwitnessed') return [];
  return (card.trace?.dropped ?? []).flatMap(ref => {
    const fix = cardsForCommit(ref, [...facts.cards ?? [], ...facts.pendingCards ?? []]).find(other => other.flaw !== null);
    return fix === undefined ? [] : [{ ref, fix }];
  });
}
export function securityFixKind(card: Card, facts: SecurityFacts): string | null {
  const fixes = securityFixes(card, facts);
  if (!fixes.length) return null;
  return fixes.every(({ fix }) => fix.flawFrom === 'date') ? 'what looks like a security fix' : 'a security fix';
}
export function securityFixLines(card: Card, facts: SecurityFacts): Text[] {
  if (card.outcome !== 'ready' && card.outcome !== 'unwitnessed') return [];
  const ending = card.suite !== null && card.suite.failed === 0
    ? 'Its tests still pass, but check that the protection is still there.' : 'Check that the protection is still there.';
  return securityFixes(card, facts).flatMap(({ ref, fix }) => {
    if (fix.flaw === null) return [];
    const advisory = fix.flaw === 'Merge commit from fork' ? 'merged from a private advisory fork' : fix.flaw;
    const path = ref.pr === null ? 'commit/' + ref.commit : 'pull/' + String(ref.pr);
    const name = linked(changeName(ref), `https://github.com/${facts.repo}/${path}`);
    const kind = fix.flawFrom === 'date' ? 'a change that looks like a security fix' : 'the security fix';
    return [line`Look at this first: it changes ${plural(ref.lines, 'line')} of ${kind} ${name} (${advisory}). ${ending}`];
  });
}
export function warningLines(f: ReportFacts): Text[] {
  const flaws = f.cards.filter((card) => card.outcome === 'brings_back').map((card) =>
    line`Do not undo ${reference(card)}: ${flawSentence(card.flawFrom).replace(/^Do not undo: /u, '').replace(/\.$/u, '')}${card.flaw === null ? '' : ', ' + flawText(card.flaw, card.flawFrom)}.`);
  const tangled = f.cards.filter((card) => card.outcome === 'tangled').map((card) => {
    const needed = card.blockedBy.length === 0 ? line`unknown changes` : joinText(card.blockedBy.map(reference), ', ');
    const blocked = card.blockedBy.flatMap(ref => cardsForCommit(ref, f.cards).filter(other => other.outcome === 'brings_back'));
    const flaws = blocked.flatMap(other => other.flaw === null ? [] : [line`${flawText(other.flaw, other.flawFrom)}`]);
    const detail = flaws.length === 0 ? line`` : line`, ${joinText(flaws, ', ')}`;
    const danger = blocked.length === 0 ? line`` : line` That brings back a known flaw${detail}, so keep both.`;
    return line`${reference(card)} cannot be undone alone. It needs ${needed} undone first.${danger}`;
  });
  return [...flaws, ...tangled];
}
export function topWarning(f: ReportFacts): Text {
  if (f.canary.result === 'unknown' && f.ended !== null) return line`SonarQube never judged our planted bug this night, so nothing is called ready.`;
  if (f.canary.result === 'unknown') return line`SonarQube has not judged our planted bug yet, so nothing is called ready. Do not pull any rollback from this night.`;
  if (f.canary.result !== 'rejected') return line`STOP: SonarQube let our planted bug through. Do not pull any rollback from this night.`;
  const flaws = f.cards.filter((card) => card.outcome === 'brings_back').length;
  const tangled = f.cards.filter((card) => card.outcome === 'tangled').length;
  return joinText([
    ...(flaws === 0 ? [] : [line`Do not undo ${flaws} of these changes: a known flaw would come back.`]),
    ...(tangled === 0 ? [] : [line`${tangled} ${tangled === 1 ? 'needs' : 'need'} another undo first.`]),
  ], ' ');
}
export function lessonLine(lesson: ReportFacts['lessons'][number], f: ReportFacts): Text {
  const known = knownChanges(f);
  const source = namedText(lesson.from, known);
  const sourceStop = /[.!?]$/u.test(plainText(source)) ? '' : '.';
  const text = narrative(lesson.text, known);
  const punctuation = /[.!?]$/u.test(plainText(text)) ? '' : '.';
  const used = [...new Set(lesson.usedBy)].filter(name => name !== lesson.from).map(name => {
    const change = known.find(item => item.name === name);
    return change === undefined ? namedText(name, known) : changeName(change);
  });
  const helped = used.length === 0 ? line`` : line` The planner read it before ${joinText(used, ', ')}.`;
  return line`${source}${sourceStop} ${text}${punctuation}${helped}`;
}
export function specialSentence(s: Summary, f: ReportFacts): Text {
  if (s.outcomes.ready > 0) return line`Nothing was merged.`;
  const counts = new Map<string, number>();
  for (const card of f.cards) counts.set(card.sentence, (counts.get(card.sentence) ?? 0) + 1);
  const main = [...counts].toSorted((a, b) => b[1] - a[1])[0];
  if (!main) return line`No completed rollback checks were recorded. Nothing was merged.`;
  return line`Most often: ${main[0]} (${plural(main[1], 'change')}). Nothing was merged.`;
}
export function reportedTime(f: ReportFacts): Text {
  return line`Report written at: ${f.writtenAt === undefined ? 'unknown' : reportTimestamp(f.writtenAt, f.utcOffsetMinutes) ?? 'unknown'}.`;
}
