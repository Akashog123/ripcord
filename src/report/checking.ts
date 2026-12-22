import type { ReportFacts } from './types.js';
import { commit, inlineCode, line, type Text } from './presentation.js';
import { allowedUrl, html } from './text.js';
import { commandTarget, reference } from './names.js';
import { htmlText, markdownText } from './presentation.js';
import { reportTime, reportTimestamp } from './time.js';

export function checkingSteps(f: ReportFacts): Text[] {
  const ready = f.cards.find((card) => card.outcome === 'ready' && card.final && card.pull);
  const name = ready === undefined ? '<change>' : commandTarget(ready, f);
  const diff = ready?.final == null ? line`No final rollback commit was recorded, so no diff command can be given.`
    : line`git diff ${commit(ready.base)} ${commit(ready.final)}`;
  const log = f.mode === 'drill' ? 'night-shift.log in the folder of this report' : 'runs/night-shift.log';
  if (f.mode === 'drill') return [line`Drill only. Read the stored evidence in this report folder.`, diff, line`Log: ${log}.`];
  const undo = f.canary.result === 'rejected' ? line`${inlineCode('npx ripcord undo ' + name)} This checks everything again and asks before it merges.`
    : line`Undo commands are withheld until the canary is rejected.`;
  return [line`npx ripcord show ${name}`, diff, line`Log: ${log} (shift ${f.shift}). Open the shift journal and the trace named on the card.`, undo];
}
export function checkingNotes(f: ReportFacts): Text[] {
  const versions = Object.entries(f.versions ?? {}).filter(([name]) => name !== 'Ripcord' || f.program === undefined).map(([name, version]) => name + ' ' + version);
  if (f.program !== undefined) versions.unshift('Ripcord ' + f.program.version + ' (' + (f.program.commit ?? 'unknown') + ')');
  const times = [line`Started ${reportTime(f.started, f.utcOffsetMinutes)}.`,
    ...(f.ended === null ? [line`This night is still open.`] : [line`Ended ${reportTime(f.ended, f.utcOffsetMinutes)}.`])];
  return [line`External effects, data migrations and published events are outside these checks. Installed package changes are not attempted; this report checks no file existence and merges nothing.`,
    line`${versions.length === 0 ? 'Versions were not recorded.' : 'Versions: ' + versions.join('; ') + '.'}`,
    ...times, ...(f.writtenAt === undefined ? [] : [line`Report written at: ${reportTimestamp(f.writtenAt, f.utcOffsetMinutes) ?? 'not recorded'}.`]),
    ...(f.traces ?? []).map((trace) => line`Trace id: ${trace.id}; file: ${trace.file}`),
    line`Spend note: ${f.spend.note}`, ...f.canary.conditions.map((condition) => line`Canary: ${condition}`)];
}
export function linkNote(f: ReportFacts): string | null {
  if (f.mode === 'drill') return null;
  const urls = f.cards.flatMap((card) => [card.pull?.url, card.sonar?.url]).filter((url): url is string => typeof url === 'string' && url !== '');
  if (!urls.some((url) => allowedUrl(url) === null)) return null;
  return f.repo === 'unknown' ? 'Links are left out because the repository of this night is not known.'
    : 'Links are left out where their recorded destination is not allowed.';
}
function commitRows(f: ReportFacts): Text[][] {
  return [[line`Base`, commit(f.base)], ...f.cards.flatMap((card) => [
    [line`${reference(card)}: original`, commit(card.commit)],
    ...(card.base === f.base ? [] : [[line`${reference(card)}: checked base`, commit(card.base)]]),
    [line`${reference(card)}: final`, card.final === null ? line`not recorded` : commit(card.final)],
    ...[...card.blockedBy, ...(card.trace?.dropped ?? [])].map((ref) => [reference(ref), commit(ref.commit)]),
  ])];
}
export function markdownCommits(f: ReportFacts): string {
  return '<details><summary>Full commit ids</summary>\n\n| Change | Commit |\n| --- | --- |\n'
    + commitRows(f).map((row) => '| ' + row.map((cell) => markdownText(cell, true, true)).join(' | ') + ' |').join('\n') + '\n\n</details>';
}
export function htmlCommits(f: ReportFacts): string {
  return '<details><summary>Full commit ids</summary><div class="table-box"><table><thead><tr><th scope="col">Change</th><th scope="col">Commit</th></tr></thead><tbody>'
    + commitRows(f).map((row) => '<tr>' + row.map((cell) => '<td>' + htmlText(cell, true) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div></details>';
}
export function htmlChecking(f: ReportFacts): string {
  const note = linkNote(f);
  return '<ol class="checks">' + checkingSteps(f).map((step) => '<li>' + htmlText(step, true) + '</li>').join('') + '</ol>'
    + checkingNotes(f).map((note) => '<p>' + htmlText(note, true) + '</p>').join('') + htmlCommits(f) + (note === null ? '' : '<p>' + html(note) + '</p>');
}
export function markdownChecking(f: ReportFacts): string[] {
  const note = linkNote(f);
  return [...checkingSteps(f).map((step, index) => String(index + 1) + '. ' + markdownText(step, true)),
    ...checkingNotes(f).map((note) => markdownText(note, true)), markdownCommits(f), ...(note === null ? [] : [note])];
}
