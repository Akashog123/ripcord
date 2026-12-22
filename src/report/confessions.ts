import type { Card, ReportFacts } from './types.js';
import type { Summary } from './summarize.js';
import { reason } from './card.js';
import { knownChanges, namedText, narrative, reference } from './names.js';
import { joinText, line, plainText, type Text } from './presentation.js';
import { duration, plural, utc } from './text.js';

export interface ConfessionGroup { title: string; lines: Text[] }
export interface Confessions { warning: Text[]; groups: ConfessionGroup[]; empty: Text[] }
function sentence(text: Text): Text {
  return /[.!?]$/u.test(plainText(text)) ? text : line`${text}.`;
}
function failedAttempts(card: Card, f: ReportFacts): Text[] {
  return card.attempts.flatMap((attempt, index) => {
    if (attempt.result !== 'failed') return [];
    const why = sentence(namedText(attempt.why ?? 'The reason is unknown', knownChanges(f)));
    const next = card.attempts[index + 1];
    const after = next === undefined ? line`We stopped there.` : line`Attempt ${next.number} ${next.result}.`;
    return [line`attempt ${attempt.number} failed. ${why} ${after}`];
  });
}
function inspectorNote(card: Card, f: ReportFacts): Text[] {
  const inspector = card.inspector;
  if (inspector === null) return [];
  if (inspector.withdrawn !== null) return [line`The inspector first objected, then took it back: ${sentence(namedText(inspector.withdrawn, knownChanges(f)))}`];
  if (inspector.verdict === 'no_objection') return [];
  const text = sentence(namedText(inspector.text ?? 'The reason is unknown', knownChanges(f)));
  if (inspector.verdict === 'withdrawn') return [line`The inspector first objected, then took it back: ${text}`];
  const action = inspector.verdict === 'ignored' ? 'was ignored' : 'raised an objection';
  return [line`The inspector ${action}. ${text}`];
}
function mistakes(f: ReportFacts): Text[] {
  const used = new Set<ReportFacts['confessions'][number]>();
  const lines = f.cards.flatMap((card) => {
    const notes = f.confessions.filter((entry) => entry.text.includes(card.name));
    notes.forEach((entry) => used.add(entry));
    const parts = [...failedAttempts(card, f), ...inspectorNote(card, f),
      ...notes.map((entry) => line`${utc(entry.at)}: ${sentence(narrative(entry.text.replace(card.name + ': ', ''), knownChanges(f)))}`)];
    return parts.length === 0 ? [] : [line`${reference(card)}: ${joinText(parts, ' ')}`];
  });
  return [...lines, ...f.confessions.filter((entry) => !used.has(entry)).map((entry) => line`${utc(entry.at)}: ${sentence(narrative(entry.text, knownChanges(f)))}`)];
}
function gaveUp(f: ReportFacts): Text[] {
  return f.cards.filter((card) => card.outcome === 'gave_up').map((card) =>
    line`${reference(card)}: ${sentence(namedText(plainText(reason(card)), f.cards))} We stopped after ${plural(card.attempts.length, 'attempt')}.`);
}
function unchecked(f: ReportFacts): Text[] {
  const groups = new Map<string, Card[]>();
  for (const card of f.cards.filter((card) => card.outcome === 'not_checked')) {
    const why = plainText(narrative(card.sentence, knownChanges(f)));
    groups.set(why, [...(groups.get(why) ?? []), card]);
  }
  const lines = Array.from(groups, ([why, cards]) => line`${namedText(why.replace(/[.!?]$/u, ''), f.cards)}: ${joinText(cards.map(reference), ', ')}.`);
  const pending = Math.max(0, f.scope.taken - f.cards.length);
  if (f.ended === null && f.scope.taken === 0) lines.push(line`The list of changes was not complete when this report was written.`);
  if (pending > 0) lines.push(line`${plural(pending, 'change')} ${pending === 1 ? 'was' : 'were'} taken but ${pending === 1 ? 'has' : 'have'} no result yet.`);
  const left = Object.entries(f.scope.left).filter(([, count]) => count > 0).map(([why, count]) => line`${plural(count, 'change')} ${why}`);
  return left.length === 0 ? lines : [...lines, line`Left out ${joinText(left, ', ')}.`];
}
function checkName(name: string): string { return name === 'typecheck' ? 'type check' : name; }
function english(values: Text[]): Text {
  if (values.length < 2) return joinText(values);
  const last = values.at(-1) ?? line``;
  return line`${joinText(values.slice(0, -1), ', ')} and ${last}`;
}
function baseline(f: ReportFacts): Text[] {
  const base = f.baseline;
  if (base === null) return [line`We do not know the state of the base tests or checks.`];
  const allGreen = base.checks.length > 0 && base.checks.every((check) => check.state === 'green');
  const names = base.checks.length > 1 ? base.checks.filter((check) => check.name !== 'test') : base.checks;
  const checkNames = names.map((check) => line`${checkName(check.name)}`);
  const green = allGreen ? line`, ${english(checkNames)} green` : line``;
  const start = line`Before we started: ${plural(base.tests, 'test')} in ${plural(base.files, 'file')}${green}.`;
  return [start,
    ...(base.checks.length === 0 ? [line`We do not know which base checks ran.`] : []),
    ...base.checks.filter((check) => check.state === 'red').map((check) => line`${checkName(check.name)} was already red.`),
    ...(allGreen ? [] : base.checks.filter((check) => check.state === 'green').map((check) => line`${checkName(check.name)} was green.`)),
    ...base.knownRed.map((test) => line`${test.file}: ${test.name} was already failing.`),
    ...base.unstable.map((test) => line`${test.file}: ${test.name} was unstable before we started.`),
    ...base.excluded.map((file) => {
      const why = sentence(line`${file.reason}`);
      return line`${file.file} was excluded. ${why}`;
    })];
}
function timeSpent(f: ReportFacts, s: Summary): Text[] {
  const parts = f.outages.filter((outage) => outage.minutes > 0).map((outage) => {
    const service = outage.service === 'Models' ? 'the model server' : outage.service;
    return line`${duration(outage.minutes)} waiting for ${service}`;
  });
  if (s.failedAttemptMinutes > 0) parts.push(line`${duration(s.failedAttemptMinutes)} on attempts that failed`);
  if (s.stoppedAttemptMinutes > 0) parts.push(line`${duration(s.stoppedAttemptMinutes)} on attempts that were cut off`);
  if (s.restarts > 0) {
    const dates = joinText(f.restarts.map((restart) => {
      const item = restart.item === null ? line` while working on an unknown change` : line` while working on ${namedText(restart.item, f.cards)}`;
      const step = line` (step ${restart.step ?? 'unknown'})`;
      return line`${utc(restart.at)}${item}${step}`;
    }), ', ');
    const down = s.downtimeMinutes > 0 ? line`${duration(s.downtimeMinutes)} down across ` : line``;
    parts.push(line`${down}${plural(s.restarts, 'restart')} at ${dates}`);
  }
  if (s.idleMinutes > 0) parts.push(line`${duration(s.idleMinutes)} idle`);
  return parts.length === 0 ? [] : [line`${joinText(parts, ', ')} (times may overlap).`];
}
function warning(f: ReportFacts): Text[] {
  if (f.canary.result === 'rejected') return [];
  return [line`${f.canary.result === 'unknown' ? 'STOP: the SonarQube canary result is unknown.' : 'STOP: SonarQube did not reject the known bug.'} Do not pull any rollback from this night.`];
}
export function confessions(f: ReportFacts, s: Summary): Confessions {
  const groups = [
    { title: 'What we got wrong', lines: mistakes(f) },
    { title: 'What we could not do', lines: gaveUp(f) },
    { title: 'What we did not check', lines: unchecked(f) },
    { title: 'What was already broken', lines: baseline(f) },
    { title: 'Where the time went', lines: timeSpent(f, s) },
  ];
  const absent = groups.filter((group) => group.lines.length === 0).map((group) => group.title.toLowerCase());
  if (f.restarts.length === 0) absent.push('restarts');
  if (f.baseline?.excluded.length === 0) absent.push('excluded files');
  return { warning: warning(f), groups: groups.filter((group) => group.lines.length > 0),
    empty: absent.length === 0 ? [] : [line`Nothing to confess about: ${absent.join(', ')}.`] };
}
