import { attemptReason, humanReason } from './attempt-reason.js';
import { restartContext } from './restarts.js';
import type { Card, ReportFacts } from './types.js';
import type { Summary } from './summarize.js';
import { isChangeItem, knownChanges, namedText, narrative, reference } from './names.js';
import { inlineCode, joinText, line, plainText, type Text } from './presentation.js';
import { duration, plural } from './text.js';

import { clock, reportTime } from './time.js';
export interface ConfessionGroup { title: string; lines: Text[] }
export interface Confessions { warning: Text[]; groups: ConfessionGroup[]; empty: Text[] }
function sentence(text: Text): Text {
  return /[.!?]$/u.test(plainText(text)) ? text : line`${text}.`;
}
function ordinal(number: number): string {
  return ({ 1: 'first', 2: 'second', 3: 'third' } as Record<number, string>)[number] ?? String(number);
}
function failedAttempts(card: Card, f: ReportFacts): Text[] {
  if (card.outcome !== 'ready' || !card.attempts.some(attempt => attempt.result === 'failed')) return [];
  return card.attempts.map((attempt, index) => {
    const label = ordinal(attempt.number);
    if (attempt.result !== 'failed') return line`The ${label} one ${attempt.result}.`;
    const why = attemptReason(attempt.why, attempt.number) || 'failed for an unknown reason';
    const action = /^(?:broke|failed|had to|met|could not)\b/iu.test(why)
      ? why.charAt(0).toLowerCase() + why.slice(1) : 'failed: ' + why;
    return sentence(line`${index === 0 ? 'the' : 'The'} ${label} attempt ${namedText(action, knownChanges(f))}`);
  });
}
function inspectorNote(card: Card, f: ReportFacts): Text[] {
  const inspector = card.inspector;
  if (inspector === null) return [];
  if (inspector.withdrawn !== null) return [line`The inspector first objected, then took it back: ${sentence(namedText(inspector.withdrawn, knownChanges(f)))}`];
  if (inspector.verdict === 'no_objection') return [];
  const text = sentence(namedText(inspector.text ?? 'The reason is unknown', knownChanges(f)));
  if (inspector.verdict === 'withdrawn') return [line`The inspector first objected, then took it back: ${text}`];
  if (!['ignored', 'unproven_objection'].includes(inspector.verdict)) return [];
  return [line`The inspector's objection was ignored. ${text}`];
}
function mistakes(f: ReportFacts): Text[] {
  const overloads = f.confessions.filter(entry => /model.*overload/iu.test(entry.text));
  const used = new Set<ReportFacts['confessions'][number]>(overloads);
  const lines = f.cards.flatMap((card) => {
    const notes = f.confessions.filter((entry) => !used.has(entry) && (entry.text.includes(card.name) || entry.item?.endsWith('/' + card.name)));
    notes.forEach((entry) => used.add(entry));
    if (card.outcome === 'tangled') return [];
    const parts = [...failedAttempts(card, f), ...inspectorNote(card, f),
      ...eventLines(notes.map(entry => ({ ...entry, text: entry.text.replace(card.name + ': ', '') })), f)];
    const unique = parts.filter((part, index) => parts.findIndex(other => plainText(other) === plainText(part)) === index);
    return unique.length === 0 ? [] : [line`${reference(card)}: ${joinText(unique, ' ')}`];
  });
  return [...lines, ...crashNotes(f), ...eventLines(overloads, f), ...eventLines(f.confessions.filter((entry) => !used.has(entry)), f)];
}
function crashNotes(f: ReportFacts): Text[] {
  const crashes = f.crashes;
  if (!crashes?.steps) return [];
  const steps = plural(crashes.steps, 'step');
  if (crashes.recovered === crashes.steps) return [line`${steps} crashed, ${crashes.steps === 1 ? 'was' : 'were'} run again and succeeded.`];
  if (crashes.recovered > 0) return [line`${steps} crashed; ${crashes.recovered} ${crashes.recovered === 1 ? 'was' : 'were'} run again and succeeded.`];
  return [line`${steps} crashed; no successful retry was recorded.`];
}
function eventLines(events: ReportFacts['confessions'], f: ReportFacts): Text[] {
  const groups = new Map<string, typeof events>();
  for (const event of events) {
    const key = /model.*overload/iu.test(event.text) ? 'model-overload' : event.text;
    groups.set(key, [...(groups.get(key) ?? []), event]);
  }
  return Array.from(groups, ([key, entries]) => {
    const ordered = entries.toSorted((a, b) => a.at.localeCompare(b.at));
    const first = ordered[0];
    if (first === undefined) return line``;
    if (entries.length === 1 && key !== 'model-overload') return line`${reportTime(first.at, f.utcOffsetMinutes)}: ${sentence(narrative(humanReason(first.text), knownChanges(f)))}`;
    const last = ordered.at(-1) ?? first;
    const span = reportTime(first.at, f.utcOffsetMinutes) === reportTime(last.at, f.utcOffsetMinutes)
      ? line`at ${clock(first.at, f.utcOffsetMinutes)}`
      : line`between ${clock(first.at, f.utcOffsetMinutes)} and ${clock(last.at, f.utcOffsetMinutes)}`;
    const times = line`${entries.length === 1 ? 'once' : plural(entries.length, 'time')} ${span}`;
    return key === 'model-overload' ? line`The model server was overloaded ${times}. ${overloadRetries(entries, f)}`
      : line`${sentence(narrative(humanReason(first.text), knownChanges(f)))} Repeated ${times}.`;
  });
}
function overloadRetries(entries: ReportFacts['confessions'], f: ReportFacts): string {
  const changes = [...new Map(entries.filter(entry => isChangeItem(entry.item))
    .toSorted((a, b) => a.at.localeCompare(b.at)).map(entry => [entry.item, entry])).values()];
  if (changes.length === 0) return '';
  const retried = changes.filter(entry => f.starts?.some(start => start.item === entry.item && start.at > entry.at)).length;
  if (retried > 0 && retried === changes.length) return 'Those changes waited and were tried again.';
  if (retried === 0) return 'Those changes waited and were not tried again before the end.';
  return 'Some changes were tried again; the others waited and were not tried again before the end.';
}
function gaveUp(f: ReportFacts): Text[] {
  return f.cards.filter((card) => card.outcome === 'gave_up').map((card) =>
    line`${reference(card)}: ${namedText(card.sentence, knownChanges(f))}`);
}
function omitted(code: string, count: number): Text {
  const single = count === 1;
  const descriptions: Record<string, string> = {
    'no-source': single ? 'touches no source file' : 'touch no source file',
    title: single ? 'is a release, chore or earlier revert' : 'are releases, chores or earlier reverts',
    'no-tests': single ? 'changes no test' : 'change no test',
    old: single ? 'is older than the window' : 'are older than the window',
    'branch-merge': single ? 'is a merge commit' : 'are merge commits',
    limit: single ? 'is above the limit for one night' : 'are above the limit for one night',
    'too-large': single ? 'is too large to read' : 'are too large to read',
  };
  const description = descriptions[code];
  const subject = plural(count, 'change');
  const verb = single ? 'was' : 'were';
  if (description === undefined) return line`${subject} ${verb} left out: ${inlineCode(code)}.`;
  const mergeParts = single ? ' Its parts were looked at one by one.' : ' Their parts were looked at one by one.';
  const parts = code === 'branch-merge' ? mergeParts : '';
  return line`${subject} ${description} and ${verb} left out.${parts}`;
}
export function uncheckedGroups(f: ReportFacts): { heading: Text; cards: Card[] }[] {
  const groups = new Map<string, Card[]>();
  for (const card of f.cards.filter((card) => card.outcome === 'not_checked')) {
    const why = plainText(narrative(card.sentence, knownChanges(f)));
    groups.set(why, [...(groups.get(why) ?? []), card]);
  }
  return Array.from(groups, ([why, cards]) => {
    const clean = why.replace(/^Not checked[:.]?\s*/iu, '').replace(/[.!?]$/u, '')
      .replace(/^the night ended before its turn$/iu, 'The night ended before their turn');
    const firstWord = clean.split(/\s/u, 1)[0] ?? '';
    const commit = /^[a-f\d]{7,40}[:.!?,]?$/iu.test(firstWord) && /\d/u.test(firstWord);
    const literal = /[/\\]|\.[a-z\d]/iu.test(firstWord) || commit || /^c-[a-f\d]+[:.!?,]?$/iu.test(firstWord);
    const reason = literal ? clean : clean.charAt(0).toUpperCase() + clean.slice(1);
    return { heading: line`${namedText(reason, f.cards)} (${plural(cards.length, 'change')})`, cards };
  });
}
export function uncheckedCards(f: ReportFacts): Text[] {
  const lines = uncheckedGroups(f).map(({ heading, cards }) =>
    line`${heading}: ${joinText(cards.slice(0, 5).map(reference), ', ')}${cards.length > 5 ? ', and ' + String(cards.length - 5) + ' more, listed under "Not checked" in the technical details' : ''}.`);
  return lines;
}
function unchecked(f: ReportFacts): Text[] {
  const lines = uncheckedCards(f);
  lines.push(...f.confessions.filter(event => event.kind === 'advisory-unchecked').map(event => line`${event.text}`));
  const pending = Math.max(0, f.scope.taken - f.cards.length);
  if (f.ended === null && f.scope.taken === 0) lines.push(line`The list of changes was not complete when this report was written.`);
  if (pending > 0) lines.push(line`${plural(pending, 'change')} ${pending === 1 ? 'was' : 'were'} taken but ${pending === 1 ? 'has' : 'have'} no result yet.`);
  return [...lines, ...Object.entries(f.scope.left).filter(([, count]) => count > 0).map(([why, count]) => omitted(why, count))];
}
function checkName(name: string): string { return name === 'typecheck' ? 'type check' : name; }
function english(values: Text[]): Text {
  if (values.length < 2) return joinText(values);
  const last = values.at(-1) ?? line``;
  return line`${joinText(values.slice(0, -1), ', ')} and ${last}`;
}
function baselineDetails(f: ReportFacts): Text[] {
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
    ...baselineTests('Already failing before we started', base.knownRed),
    ...baselineTests('Unstable before we started', base.unstable),
    ...base.excluded.map((file) => {
      const reason = file.reason.replace(/[.!?]$/u, '').replace(/^because\s+/iu, '');
      const why = /^(?:did|does|was|could|would|has|had)\b/iu.test(reason) ? 'it ' + reason : reason.charAt(0).toLowerCase() + reason.slice(1);
      return line`Left out: ${file.file}, because ${why}.`;
    })];
}
function baselineTests(label: string, tests: { name: string; file: string }[]): Text[] {
  const names = tests.map(test => line`${test.name} (${test.file})`);
  return tests.length === 0 ? [] : [line`${label}: ${joinText(names, ', ')}.`];
}
function baseline(f: ReportFacts): Text[] {
  return baselineDetails(f);
}
function timeSpent(f: ReportFacts, s: Summary): Text[] {
  const parts = f.outages.slice(0, 5).filter((outage) => outage.minutes === null || outage.minutes > 0).map((outage) => {
    const service = outage.service === 'Models' ? 'the model server' : outage.service;
    const end = outage.to === undefined && (outage.from !== undefined || outage.minutes === null) ? '; end not recorded' : '';
    return line`${outage.minutes === null ? 'time not known' : duration(outage.minutes)} waiting for ${service}${end}`;
  });
  if (f.outages.length > 5) parts.push(line`and ${f.outages.length - 5} more, listed in the technical details`);
  if (s.failedAttemptMinutes > 0) parts.push(line`${duration(s.failedAttemptMinutes)} on attempts that failed`);
  if (s.stoppedAttemptMinutes > 0) parts.push(line`${duration(s.stoppedAttemptMinutes)} on attempts that were cut off`);
  if (s.restarts > 0) {
    const dates = joinText(f.restarts.slice(0, 5).map(restart => restartContext(f, restart)), '; ');
    let down = line``;
    if (s.downtimeMinutes === null) down = line`downtime not known across `;
    else if (s.downtimeMinutes > 0) down = line`${duration(s.downtimeMinutes)} down across `;
    parts.push(line`${down}${plural(s.restarts, 'restart')} at ${dates}${f.restarts.length > 5 ? '; and ' + String(f.restarts.length - 5) + ' more, listed in the technical details' : ''}`);
  }
  if (s.idleMinutes !== null && s.idleMinutes > 0) parts.push(line`${duration(s.idleMinutes)} idle`);
  return parts.length === 0 ? [] : [line`${joinText(parts, ', ')} (times may overlap).`];
}
function warning(f: ReportFacts): Text[] {
  if (f.canary.result === 'rejected') return [];
  return [line`${f.canary.result === 'unknown' ? 'STOP: the SonarQube canary result is unknown.' : 'STOP: SonarQube did not reject the known bug.'} Do not pull any rollback from this night.`];
}
export function confessionDetails(f: ReportFacts, s: Summary): ConfessionGroup[] {
  return [
    { title: 'What we got wrong', lines: mistakes(f) },
    { title: 'What we could not do', lines: gaveUp(f) },
    { title: 'What we did not check', lines: unchecked(f) },
    { title: 'What was already broken', lines: baseline(f) },
    { title: 'Where the time went', lines: timeSpent(f, s) },
  ];
}
export function confessions(f: ReportFacts, s: Summary): Confessions {
  const groups = confessionDetails(f, s);
  const absent: string[] = [];
  if (f.cards.length > 0 && f.cards.every((card) => card.inspector !== null && card.inspector.verdict === 'no_objection' && card.inspector.withdrawn === null)) absent.push('wrong objections');
  if (f.restarts.length === 0 && !f.crashes?.steps && !f.confessions.some(entry => entry.kind === 'crashed')) absent.push('crashes');
  if (f.outages.length === 0) absent.push('outages');
  if (f.baseline?.excluded.length === 0) absent.push('excluded files');
  let remaining = 12;
  const limited = groups.map((group, index) => {
    const reserved = groups.slice(index + 1).reduce((count, later) => count + Math.min(2, later.lines.length), 0);
    const allowance = Math.min(5, Math.max(0, remaining - reserved));
    const count = group.lines.length > allowance ? Math.max(0, allowance - 1) : group.lines.length;
    const lines = group.lines.slice(0, count);
    const hidden = group.lines.length - count;
    if (hidden > 0 && allowance > 0) lines.push(line`and ${hidden} more, listed in the technical details`);
    remaining -= lines.length;
    return { ...group, lines };
  }).filter((group) => group.lines.length > 0);
  const absentNames = absent.map(value => line`${value}`);
  const empty = absent.length === 0 ? [] : [line`We also looked for ${english(absentNames)}, and found none.`];
  return { warning: warning(f), groups: limited, empty };
}
