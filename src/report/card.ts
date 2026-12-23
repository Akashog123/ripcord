import { flawText } from '../changes/advisories.js';
import { attemptReason, humanReason } from './attempt-reason.js';
import type { Card } from './types.js';
import { allowedUrl, duration, money, plural, visibleControls } from './text.js';
import { commit, joinText, line, plainText, prose, type Text } from './presentation.js';
import { normalize, type CardFacts } from './normalize.js';
import { commandTarget, narrative, reference } from './names.js';
export { changeName, reference } from './names.js';
import { reportTime } from './time.js';
import { securityFixLines } from './wording.js';

export const outcomes = {
  ready: 'Tested rollback', unwitnessed: 'Rollback, but no test shows a difference',
  tangled: 'Cannot be undone alone', brings_back: 'Do not undo: a known flaw comes back',
  gave_up: 'We could not do it', not_checked: 'Not checked',
};
export function cardTitle(card: Card, facts: CardFacts): Text {
  const pending = facts.ended === null && facts.pendingCards?.some(item => item.name === card.name);
  const title = card.outcome === 'brings_back' && (card.flawFrom === 'crew' || card.flawFrom === 'date')
    ? card.sentence.replace(/\.$/u, '') : outcomes[card.outcome];
  return line`${facts.mode === 'drill' ? 'DRILL: ' : ''}${pending ? 'No result yet' : title}: ${reference(card)}`;
}
export function reason(card: Card): Text {
  const last = card.attempts.at(-1);
  const why = attemptReason(last?.why ?? null, last?.number ?? 0);
  return why == null ? line`${prose(humanReason(card.sentence))}` : line`${why}`;
}
function gitDifference(card: Card): Text[] {
  if (!card.control || card.trace?.sameAsGit !== false) return [];
  const preview = card.gitDiff.slice(0, 20);
  return ['git', 'ours'].flatMap((side) => {
    const label = side === 'git' ? 'Git would write' : 'This rollback has';
    const entries = preview.filter((entry) => entry.side === side);
    return entries.length === 0 ? [line`${label}: ${card.gitDiff.length >= 20 ? 'nothing in the first 20 lines' : 'nothing'}.`] : [line`${label}:`, ...entries.map((entry) => line`${entry.file}:${entry.line}: ${entry.text.trimStart()}`)];
  }).concat(card.gitDiff.length > 20 ? [line`More differences are recorded; showing the first 20 lines.`] : []);
}
function readLines(card: Card): Text[] {
  const trace = card.trace;
  const lines = trace === null ? [] : [
    ...trace.dropped.map((ref) => line`Also lost: ${plural(ref.lines, 'line')} from ${reference(ref)}.`),
  ];
  if (card.blockedBy.length > 0) lines.push(line`Blocked by: ${joinText(card.blockedBy.map(reference))}.`);
  return [...lines, ...gitDifference(card), ...(card.sonar?.issues ?? []).map((issue) => {
    const location = issue.line === null ? line`${issue.file}` : line`${issue.file}:${issue.line}`;
    return line`${issue.rule}: ${issue.message} (${location})`;
  })];
}
function controlLines(card: Card): Text[] {
  if (!card.control || card.trace?.sameAsGit == null) return [];
  return [line`${card.trace.sameAsGit ? "Control: identical to Git's exact reverse patch." : "Control: differs from Git's reverse patch. Compare Git would write with This rollback has."}`];
}
function suiteLines(card: Card): Text[] {
  if (card.suite === null) return [];
  const suite = card.suite;
  return [line`Suite: ${plural(suite.passed, 'test')} passed; ${suite.failed} failed; ${suite.knownRed} known red; ${suite.skipped} skipped.`];
}
function quotePreview(words: string): string {
  if (words.length < 600) return words;
  const prefix = words.slice(0, 600);
  let boundary = prefix.length;
  while (boundary > 0 && !/\s/u.test(prefix[boundary - 1] ?? '')) boundary--;
  return prefix.slice(0, boundary).trimEnd() + '...';
}
function tirionLines(card: Card): Text[] {
  if (card.tirion === null) return [];
  const tirion = card.tirion;
  const sessions = tirion.sessions.length === 0 ? '' : tirion.sessions.join(', ') + '; ';
  const lines = [line`Tirion: ${sessions}${plural(tirion.toolCalls, 'tool call')}; ${tirion.refused} refused; ${duration(tirion.minutes)}; ${money(tirion.micros, tirion)}.`];
  if (tirion.words.trim()) lines.push(line`Tirion's words, not checked by us: "${prose(quotePreview(tirion.words))}"`);
  return lines;
}
function evidenceLines(card: Card): Text[] {
  const lines = [...controlLines(card), ...suiteLines(card), ...(card.recounted ?? []).map(entry => {
    const numbers = (text: string): string => (text.match(/\b\d+(?:\.\d+)?\b/gu) ?? []).join(', ');
    const from = numbers(entry.old), to = numbers(entry.new);
    const detail = from && to && from !== to ? `${from} became ${to}` : `${entry.old.trim()} became ${entry.new.trim()}`;
    return line`Recounted: ${entry.file}:${entry.line}, ${detail}.`;
  })];
  if (card.trace !== null) lines.push(line`Trace: ${plural(card.trace.left, 'line')} of the original source change left.`);
  if (card.sonar !== null) {
    lines.push(line`SonarQube: ${card.sonar.gate}.`);
    if (card.sonar.newLines !== null) lines.push(line`New lines judged: ${card.sonar.newLines}.`);
  }
  if (card.inspector !== null) {
    lines.push(line`Inspector: ${card.inspector.verdict.replace(/_/gu, ' ')}.`);
    const withdrawn = card.inspector.withdrawn ?? (card.inspector.verdict === 'withdrawn' ? card.inspector.text : null);
    if (withdrawn !== null) lines.push(line`The inspector first objected, then took it back: ${withdrawn}`);
    if (!card.inspector.sawWholeDiff) lines.push(line`Inspector did not see the whole diff.`);
    if (card.inspector.verdict === 'unproven_objection') lines.push(line`The objection's location was not found in the diff.`);
    if (card.inspector.text?.trim()) lines.push(line`${card.inspector.text}`);
  }
  return lines;
}
function releaseLine(releasedIn: Card['releasedIn']): string {
  if (releasedIn === null) return 'not released yet';
  if (releasedIn === 'unknown') return 'release not known';
  return 'first released in ' + releasedIn;
}
function metadataLines(card: Card, facts: CardFacts): Text[] {
  const conflicts = card.git.conflicts.length === 0 ? '' : '; conflicts: ' + card.git.conflicts.join(', ');
  const release = releaseLine(card.releasedIn);
  const lines = [line`Internal name: ${card.name}.`, line`Repository: ${facts.repo}. Change: ${commit(card.commit)}.`,
    line`Written by ${card.author}, on main since ${reportTime(card.merged, facts.utcOffsetMinutes)}; ${release}.`,
    line`Git: ${card.git.state}${conflicts}.`, line`Checks use base: ${commit(card.base)}.`];
  if (card.base !== facts.base) lines.push(line`This differs from the night's base: ${commit(facts.base)}.`);
  if (card.final !== null) lines.push(line`Final commit: ${commit(card.final)}.`);
  if (reportTime(card.testedAt) !== 'unknown') lines.push(line`Tested at ${reportTime(card.testedAt, facts.utcOffsetMinutes)}.`);
  if (card.checkMinutes !== null) lines.push(line`A new check takes ${duration(card.checkMinutes)}.`);
  if (card.branch !== null) lines.push(line`Branch: ${card.branch}.`);
  if (card.traceId !== null) lines.push(line`Trace id: ${card.traceId}.`);
  const lessons = card.lessonsUsed.map((value) => line`${prose(value)}`);
  if (lessons.length > 0) lines.push(line`Lessons used: ${joinText(lessons)}.`);
  return lines;
}
function unknownLine(card: Card): Text[] {
  const fields: [string, boolean][] = [
    ['SonarQube', card.sonar === null], ['suite', card.suite === null], ['inspector', card.inspector === null],
    ['Tirion', card.tirion === null], ['trace', card.trace === null], ['Git comparison', card.control && card.trace?.sameAsGit == null],
    ['branch', card.branch === null], ['final commit', card.final === null], ['trace id', card.traceId === null],
    ['commit date', reportTime(card.merged) === 'unknown'], ['test time', reportTime(card.testedAt) === 'unknown'], ['recheck duration', card.checkMinutes === null],
    ['inspector text', card.inspector?.text === null], ['SonarQube new lines', card.sonar?.newLines === null],
  ];
  const unknown = fields.filter(([, missing]) => missing).map(([label]) => line`${label}`);
  for (const attempt of card.attempts) {
    if (!attempt.step?.trim()) unknown.push(line`attempt ${attempt.number} step`);
    if (attempt.result !== 'passed' && !attempt.why?.trim()) unknown.push(line`attempt ${attempt.number} reason`);
  }
  for (const issue of card.sonar?.issues ?? []) {
    if (issue.line === null) unknown.push(line`line for ${issue.rule}`);
  }
  return unknown.length === 0 ? [] : [line`Not recorded: ${joinText(unknown, ', ')}.`];
}
function attemptLine(attempt: Card['attempts'][number]): Text {
  if (attempt.result === 'passed') return line`Attempt ${attempt.number} passed all checks in ${duration(attempt.minutes)}.`;
  const steps: Record<string, string> = { suite: 'the full suite', sonar: 'SonarQube', rewrite: 'the rewrite', trace: 'the source trace', inspect: 'the inspection', witness: 'the test witness', tests: 'the target checks', revert: 'the Git undo' };
  const step = attempt.step === null ? 'an unrecorded step' : steps[attempt.step] ?? attempt.step;
  const detail = attemptReason(attempt.why, attempt.number);
  const why = detail ? line`: ${detail}` : line`.`;
  const end = detail && !/[.!?]$/u.test(detail) ? '.' : '';
  return line`Attempt ${attempt.number} ${attempt.result} at ${step} after ${duration(attempt.minutes)}${why}${end}`;
}
interface ReadGroup { title: string; lines: Text[]; items?: Text[]; code?: string[]; more?: number }
function newLines(card: Card): ReadGroup[] {
  const entries = card.trace?.added ?? [];
  const files = new Map<string, string[]>();
  for (const entry of entries.slice(0, 12)) {
    const rows = files.get(entry.file) ?? [];
    rows.push(`${String(entry.line)}: ${entry.text}`);
    files.set(entry.file, rows);
  }
  const groups: ReadGroup[] = Array.from(files, ([file, code]) => ({ title: `Read these lines in ${file}, new in this rollback:`, lines: [], code }));
  const last = groups.at(-1);
  const count = card.trace?.addedCount ?? entries.length;
  if (last && count > 12) last.more = count - 12;
  return groups;
}
function readGroups(card: Card): ReadGroup[] {
  const groups = [
    { title: 'Not restored', lines: card.notRestored.map((entry) => line`${entry.file}:${entry.line}: ${entry.text.trimStart()}`) },
    { title: 'Also removed', lines: card.olderLost.length === 0 ? [] : [
      line`This undo also takes out ${plural(card.olderLost.length, 'line')} that ${card.olderLost.length === 1 ? 'is' : 'are'} older than the change.`,
      ...(card.inspector?.sawWholeDiff === true && card.inspector.verdict === 'no_objection' ? [line`The inspector saw it and had no objection.`] : []),
    ], items: card.olderLost.map((entry) => line`${entry.file}:${entry.line}: ${entry.text.trimStart()}`) },
    { title: 'Outside the change', lines: card.outside.map((path) => line`${path}`) },
  ];
  return [...newLines(card), ...groups.filter((group) => group.lines.length > 0)];
}
function testLines(card: Card): Text[] {
  const count = card.noticedCount ?? card.noticed.length;
  const preview = card.noticed.slice(0, 5);
  const noticed = count === 0 ? [line`No test is recorded as noticing this undo.`]
    : [line`Tests that notice this undo:`, ...preview.map((test) => line`${test.file}: ${test.name}`),
      ...(count > preview.length ? [line`and ${count - preview.length} more`] : [])];
  return card.unstable === 0 ? noticed : [...noticed, line`${plural(card.unstable, 'unstable test')} gave different results tonight and ${card.unstable === 1 ? 'was' : 'were'} not used.`];
}
function answerSentence(card: Card): Text {
  let text = humanReason(card.sentence);
  const prefix = outcomes[card.outcome] + '.';
  while (text.startsWith(prefix)) text = text.slice(prefix.length).trimStart();
  return narrative(text, [card]);
}
export function technicalGroups(card: Card, facts: CardFacts): ReadGroup[] {
  const metadata = metadataLines(card, facts);
  const change = metadata.filter((value) => plainText(value).startsWith('Written by '));
  const checked = metadata.filter((value) => /^(?:Git:|Tested at |A new check)/u.test(plainText(value)));
  const made = metadata.filter((value) => plainText(value).startsWith('Lessons used:'));
  const where = metadata.filter((value) => !change.includes(value) && !checked.includes(value) && !made.includes(value));
  return [
    { title: 'How it was made', lines: [...card.attempts.map(attemptLine), ...tirionLines(card), ...made] },
    { title: 'What was checked', lines: [...evidenceLines(card), ...reanalysisLines(card), ...checked] },
    { title: 'Where it is', lines: where },
    { title: 'The change', lines: change },
  ];
}
function reanalysisLines(card: Card): Text[] {
  const count = card.sonarReanalyses ?? 0;
  if (count <= 0) return [];
  const times = ['once', 'twice'][count - 1] ?? String(count) + ' times';
  return [line`SonarQube was asked again ${times}.`];
}
export interface CardSections { answer: Text[]; command: Text | null; tests: Text[]; read: Text[]; kept: Text[]; readGroups: ReadGroup[]; attempts: Text[]; technical: Text[] }
function cardCommand(card: Card, facts: CardFacts): Text | null {
  if (facts.mode === 'drill') return line`drill only`;
  return card.outcome === 'ready' && card.final && card.pull ? line`npx ripcord undo ${commandTarget(card, facts)}` : null;
}
export function cardSections(card: Card, facts: CardFacts): CardSections {
  const kept = card.kept.map(path => line`${path}`);
  return {
    answer: [answerSentence(card), ...securityFixLines(card, facts), ...(card.flaw === null ? [] : [line`Known flaw: ${flawText(card.flaw, card.flawFrom)}`])],
    command: cardCommand(card, facts),
    tests: testLines(card),
    read: readLines(card),
    kept: card.kept.length === 0 ? [] : [line`Left as it is on purpose: ${joinText(kept, ', ')}.`],
    readGroups: readGroups(card),
    attempts: card.attempts.map(attemptLine),
    technical: [...tirionLines(card), ...evidenceLines(card), ...reanalysisLines(card), ...metadataLines(card, facts), ...unknownLine(card)],
  };
}
export function cardLines(card: Card, facts: CardFacts): Text[] {
  const sections = cardSections(card, facts);
  return [...sections.answer, ...(sections.command === null ? [] : [sections.command]), ...sections.tests, ...sections.read,
    ...sections.readGroups.flatMap((group) => [line`${group.title}${group.code ? '' : ':'}`, ...group.lines, ...(group.code ?? []).map(row => line`${row}`), ...(group.more ? [line`and ${group.more} more`] : []), ...(group.items ?? []).map(item => line`- ${item}`)]), ...sections.kept,
    line`Technical details`, ...sections.attempts, ...sections.technical];
}
export function checkingCard(card: Card): Text {
  const relatedRefs = new Map([...card.blockedBy, ...(card.trace?.dropped ?? [])].map((ref) => [ref.commit, ref]));
  const refs = Array.from(relatedRefs.values(), (ref) => line`${reference(ref)} (${commit(ref.commit)})`);
  const final = card.final === null ? line`unknown` : commit(card.final);
  const related = refs.length === 0 ? line`` : line` Related commits: ${joinText(refs)}.`;
  return line`${reference(card)}: original ${commit(card.commit)}; final ${final}.${related}`;
}
export function renderCard(input: Card, facts: CardFacts): string {
  const card = normalize({ ...facts, cards: [input] }).cards[0];
  if (card === undefined) throw new Error('Card normalization returned no card.');
  const prefix = facts.mode === 'drill' ? 'DRILL ' : '';
  const urls = (facts.mode === 'drill' ? [] : [card.pull?.url, card.sonar?.url]).filter((url): url is string => typeof url === 'string' && url !== '').map((url) => allowedUrl(url) ?? 'Link withheld.');
  const lines = [plainText(cardTitle(card, facts)), ...cardLines(card, facts).map((value) => plainText(value)),
    'How to check this report', `Base: ${facts.base}.`, plainText(checkingCard(card), true), ...urls];
  return lines.map((value) => prefix + visibleControls(value, true)).join('\n') + '\n';
}
