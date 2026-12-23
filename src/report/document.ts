import type { Card, ReportFacts } from './types.js';
import { isCrewCapReason } from '../durable/crew-cap.js';
import type { Summary } from './summarize.js';
import { lessonLine, reportedTime, securityFixLines, sonarSentence, warningLines } from './wording.js';
import { checkingCard } from './card.js';
import { commandTarget, knownChanges, narrative, reference } from './names.js';
import { confessions, type Confessions } from './confessions.js';
import { duration, money, plural, utc } from './text.js';
import { commit, line, plainText, type Text } from './presentation.js';

export interface Link { label: Text; url: string }
export type Cell = Text | Link;
export interface Section { title: string; lines: Text[]; confessions?: Confessions }
export function controlSentence(s: Summary): Text {
  const unfinished = s.controlUnfinished === 0 ? line`` : line` ${s.controlUnfinished} more had no turn or no finished rollback, so there was nothing to compare.`;
  const other = s.controlUnknown - s.controlUnfinished;
  const verb = other === 1 ? 'was' : 'were';
  const extra = line`${unfinished}${other === 0 ? '' : ' ' + String(other) + ' more ' + verb + ' not compared.'}`;
  if (s.compared === 0) return line`No rollback could be compared with Git's own undo this night.`;
  const compared = line`Tirion matched Git's exact undo in ${s.matches} of ${plural(s.controls, 'case')} where Git could do it alone.`;
  return line`${compared}${extra}`;
}
function canaryValue(f: ReportFacts): string {
  if (f.canary.result === 'rejected') return 'rejected our planted bug, as it should';
  if (f.canary.result === 'not_rejected') return 'let our planted bug through: nothing below is called ready';
  return f.ended === null ? 'has not judged our planted bug yet' : 'never judged our planted bug this night';
}
export interface Vital { label: string; value: Text }
function unknownPrice(count: number): string {
  const verb = count === 1 ? 'counts' : 'count';
  const pronoun = count === 1 ? 'it' : 'them';
  return plural(count, 'call') + ' had no known price and ' + verb + ' with the full amount set aside for ' + pronoun;
}
function spendingValue(f: ReportFacts): Text {
  const amount = money(f.spend.tirionMicros + f.spend.omegaMicros, { unknownCalls: 0, estimated: false });
  const estimate = f.spend.estimated ? ' estimated' : '';
  const reserved = f.spend.reservedMicros ?? 0;
  const aside = reserved > 0 ? '; up to ' + money(reserved, { unknownCalls: 0, estimated: false }) + ' more is set aside for work that is running' : '';
  const unknown = f.spend.unknownCalls;
  const missing = unknown === 0 ? '' : '. ' + unknownPrice(unknown);
  return line`${amount}${estimate}${aside}${missing}`;
}
export function vitalSigns(f: ReportFacts, s: Summary): Vital[] {
  return [
    { label: 'Worked', value: line`${duration(s.workedMinutes)}` }, { label: 'Idle', value: line`${duration(s.idleMinutes)}` },
    { label: 'Restarts', value: line`${s.restarts === 0 ? 'no restarts' : s.restarts}` }, { label: 'Changes looked at', value: line`${s.total}` }, { label: 'Left out', value: line`${s.leftOut}` },
    { label: 'Spend', value: spendingValue(f) },
    { label: 'Base', value: line`${commit(f.base)}${f.baseTitle ? ' ' + f.baseTitle : ''}` },
    { label: 'Shift', value: f.repo === 'unknown' ? line`${f.shift}` : line`${f.shift} (${f.repo})` }, { label: 'SonarQube test', value: line`${canaryValue(f)}` },
  ].filter((row) => plainText(row.value) !== 'unknown');
}
export function numberLines(s: Summary): Text[] {
  return [sonarSentence(s)];
}
export function numberRows(s: Summary): Text[][] {
  const rows = [
    [line`needs other undos first`, line`${s.outcomes.tangled}`], [line`brings back a flaw`, line`${s.outcomes.brings_back}`],
    [line`no test would notice`, line`${s.outcomes.unwitnessed}`], [line`gave up`, line`${s.outcomes.gave_up}`],
    [line`not checked`, line`${s.outcomes.not_checked}`],
  ];
  if (s.pending > 0) rows.push([line`no result yet`, line`${s.pending}`]);
  return s.canaryBlocked ? rows : [[line`ready`, line`${s.outcomes.ready}`], ...rows];
}
function gitAlone(card: Card): Text {
  if (card.git.state === 'conflict') return line`could not`;
  if (card.git.state !== 'clean') return line`unknown`;
  if (card.trace?.sameAsGit == null) return line`could; comparison unknown`;
  return line`${card.trace.sameAsGit ? 'same result' : 'different result'}`;
}
function firstTest(card: Card): Text {
  const test = card.noticed[0];
  if (test === undefined) return line`unknown`;
  const count = card.noticedCount ?? card.noticed.length;
  const more = count > 1 ? ' and ' + String(count - 1) + ' more' : '';
  return line`${test.file}: ${test.name}${more}`;
}
export function readyGroups(f: ReportFacts): { first: Card[]; more: Card[] } {
  const ready = f.cards.filter((card) => card.outcome === 'ready');
  const first = ready.filter((card) => card.git.state !== 'clean');
  const clean = ready.filter((card) => card.git.state === 'clean');
  return ready.length > 12 ? { first, more: clean } : { first: [...first, ...clean], more: [] };
}
function readyCommand(card: Card, f: ReportFacts): Text {
  if (f.mode === 'drill') return line`drill only`;
  if (!card.final || !card.pull) return line`Undo unavailable: stored final commit or pull request missing.`;
  return line`npx ripcord undo ${commandTarget(card, f)}`;
}
function readyLabel(card: Card, f: ReportFacts): Text {
  const note = securityFixLines(card, f).length === 0 ? '' : ' (changes a security fix, read its card)';
  return line`${reference(card)}${note}`;
}
export function readyRows(f: ReportFacts, cards = readyGroups(f).first): Cell[][] {
  return cards.map((card) => [
    f.mode === 'drill' || card.pull === null ? readyLabel(card, f) : { label: readyLabel(card, f), url: card.pull.url }, gitAlone(card),
    firstTest(card),
    readyCommand(card, f),
  ]);
}
export function sections(f: ReportFacts, s: Summary): Section[] {
  return [
    { title: 'Do not pull these', lines: warningLines(f) },
    { title: 'No test would notice', lines: f.cards.filter((c) => c.outcome === 'unwitnessed').map((c) => line`${reference(c)}. ${narrative(c.sentence, knownChanges(f))}`) },
    { title: '3:40 AM confessions', lines: [], confessions: confessions(f, s) },
    { title: 'What the crew learned', lines: f.lessons.filter(lesson => !isCrewCapReason(lesson.text)).map((lesson) => lessonLine(lesson, f)) },
  ].filter((section) => section.confessions !== undefined || section.lines.length > 0);
}
function checkingInstruction(f: ReportFacts): string {
  if (f.mode === 'drill') return 'Drill only. Read the stored evidence in this report folder.';
  return f.canary.result === 'rejected' ? 'Repeat a check: npx ripcord show <change>, then npx ripcord undo <change>. The latter checks again before asking a person to merge.' : 'Use npx ripcord show <change> to inspect the evidence. Undo commands are withheld until the canary is rejected.';
}
export function checking(f: ReportFacts): Text[] {
  const folder = f.mode === 'drill' ? 'night-shift.log in the folder of this report' : 'runs/night-shift.log';
  const instruction = checkingInstruction(f);
  return [line`${instruction}`, line`Pinned base commit: ${commit(f.base)}. Each card names the final commit and trace id when they were recorded.`,
    ...(f.traces ?? []).map(trace => line`Trace id: ${trace.id}; file: ${trace.file}.`),
    reportedTime(f), ...f.cards.map(checkingCard), line`Started ${utc(f.started)}; ended ${utc(f.ended)}; planned end ${utc(f.plannedEnd)}.`,
    ...(f.program ? [line`Ripcord version: ${f.program.version}; Ripcord commit: ${f.program.commit ?? 'unknown'}.`] : []),
    line`Spend note: ${f.spend.note}`, ...f.canary.conditions.map((condition) => line`Canary: ${condition}`),
    line`Log: ${folder} (shift ${f.shift}). Consult the shift journal and the trace named on each card; no file existence was checked by this report.`,
    line`External effects, data migrations and published events are outside these checks. Installed package changes are not attempted. Nothing is merged by this report.`];
}
