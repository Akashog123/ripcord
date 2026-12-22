import { flawText } from '../changes/advisories.js';
import type { ReportFacts } from './types.js';
import type { Summary } from './summarize.js';
import { changeName, knownChanges, namedText, narrative, reference } from './names.js';
import { joinText, line, plainText, type Text } from './presentation.js';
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
export function warningLines(f: ReportFacts): Text[] {
  const flaws = f.cards.filter((card) => card.outcome === 'brings_back').map((card) =>
    line`Do not undo ${reference(card)}: a known flaw comes back${card.flaw === null ? '' : ', ' + flawText(card.flaw)}.`);
  const tangled = f.cards.filter((card) => card.outcome === 'tangled').map((card) => {
    const needed = card.blockedBy.length === 0 ? line`unknown changes` : joinText(card.blockedBy.map(reference), ', ');
    const blocked = card.blockedBy.flatMap((ref) => f.cards.filter((other) => other.commit === ref.commit && other.outcome === 'brings_back'));
    const flaws = blocked.flatMap(other => other.flaw === null ? [] : [line`${flawText(other.flaw)}`]);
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
function ordinal(value: string): string {
  return ({ '1': 'first', '2': 'second', '3': 'third' } as Record<string, string>)[value] ?? 'attempt ' + value;
}
export function lessonLine(lesson: ReportFacts['lessons'][number], f: ReportFacts): Text {
  const text = narrative(lesson.text, knownChanges(f));
  const punctuation = /[.!?]$/u.test(plainText(text)) ? '' : '.';
  const from = /^(c-[a-fA-F\d]{10}) attempt (\d+)$/u.exec(lesson.from);
  const used = lesson.usedBy.length === 1 ? /^(c-[a-fA-F\d]{10}) attempt (\d+)$/u.exec(lesson.usedBy[0] ?? '') : null;
  const card = knownChanges(f).find((item) => item.name === from?.[1]);
  if (card !== undefined && from !== null && used !== null && used[1] === from[1]) {
    return line`${text}${punctuation} Learned from the ${ordinal(from[2] ?? '')} attempt at ${changeName(card)}, used in the ${ordinal(used[2] ?? '')}.`;
  }
  return line`${text}${punctuation} Learned from ${namedText(lesson.from, knownChanges(f))}. Used by ${namedText(lesson.usedBy.join(', ') || 'none', knownChanges(f))}.`;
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
