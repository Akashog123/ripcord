import type { Card, ReportFacts } from './types.js';
import { cardSections, cardTitle } from './card.js';
import { summarize, type Summary } from './summarize.js';
import { allowedUrl, html, plural } from './text.js';
import { htmlText, line, markdownText, plainText, type Text } from './presentation.js';
import { normalizeReport } from './normalize.js';
import { checking, controlSentence, numberLines, numberRows, readyRows, sections, vitalSigns, type Cell, type Section } from './document.js';
import { style } from './style.js';
import { specialSentence, topWarning, unfinished } from './wording.js';

const headers = ['Change', 'Git alone', 'Tests that notice', 'Undo it'];
function tag(name: string, body: string, attributes = ''): string {
  return `<${name}${attributes}>${body}</${name}>`;
}
function paragraphs(lines: Text[], full = false): string {
  return lines.map((line) => tag('p', htmlText(line, full))).join('');
}
function headline(f: ReportFacts, s: Summary): string {
  // A generated headline cannot introduce unverified model numbers or names.
  if (s.canaryBlocked) return (f.mode === 'drill' ? 'DRILL: ' : '') + 'Verification blocked by the canary';
  const text = s.outcomes.ready === 0 ? 'No tested rollbacks are ready' : plural(s.outcomes.ready, 'tested rollback') + ' waiting for a person';
  return (f.mode === 'drill' ? 'DRILL: ' : '') + text;
}
function drill(f: ReportFacts): Text[] {
  return f.mode === 'drill' ? [line`DRILL: Tirion, the models, GitHub and SonarQube were stand-ins.`] : [];
}
function mdCell(cell: Cell, table = false): string {
  if ('parts' in cell) return markdownText(cell, false, table);
  const url = allowedUrl(cell.url);
  return url === null ? markdownText(line`${cell.label} (link withheld)`, false, table) : `[${markdownText(cell.label, false, table)}](<${url.replace(/>/gu, '%3E').replace(/</gu, '%3C')}>)`;
}
function htmlCell(cell: Cell): string {
  if ('parts' in cell) return htmlText(cell);
  const url = allowedUrl(cell.url);
  return url === null ? htmlText(line`${cell.label} (link withheld)`) : tag('a', htmlText(cell.label), ' href="' + html(url) + '"');
}
function links(card: Card): Cell[] {
  const result: Cell[] = [];
  if (card.pull !== null && card.pull.url.trim()) result.push({ label: line`Pull request #${card.pull.number}`, url: card.pull.url });
  if (card.sonar !== null && card.sonar.url.trim()) result.push({ label: line`SonarQube analysis`, url: card.sonar.url });
  return result;
}
function mdCard(card: Card, f: ReportFacts): string {
  const sections = cardSections(card, f);
  const overview = [...sections.answer.map((value) => markdownText(value)),
    ...(sections.command === null ? [] : [commandBox(sections.command)]),
    ...[...sections.tests, ...sections.read].map((value) => markdownText(value))];
  const groups = sections.readGroups.map((group) => '#### ' + group.title + '\n\n' + group.lines.map((value) => markdownText(value)).join('\n\n'));
  const answer = [...overview, ...groups, ...sections.kept.map((value) => markdownText(value))].join('\n\n');
  const technical = [...sections.attempts, ...sections.technical].map((value) => markdownText(value));
  const references = links(card).map((link) => mdCell(link));
  const title = markdownText(cardTitle(card, f)).replace(/\\</gu, '&lt;');
  return tag('details', '\n' + tag('summary', title) + '\n\n' + answer + '\n\n'
    + tag('details', '<summary>Technical details</summary>\n\n' + [...technical, ...references].join('\n\n') + '\n\n', ' class="technical"') + '\n\n', ' class="card"');
}
function cardParagraph(value: Text): string {
  const text = htmlText(value);
  const raw = plainText(value);
  const code = raw.startsWith('Read these lines: ') || raw.startsWith('ripcord undo ');
  return tag('p', code ? tag('code', text) : text);
}
function commandBox(command: Text): string {
  return tag('div', tag('code', htmlText(command)), ' class="command" tabindex="0"');
}
function htmlCard(card: Card, f: ReportFacts): string {
  const sections = cardSections(card, f);
  const groups = sections.readGroups.map((group) => tag('h3', html(group.title)) + group.lines.map(cardParagraph).join('')).join('');
  const answer = sections.answer.map(cardParagraph).join('') + (sections.command === null ? '' : commandBox(sections.command))
    + [...sections.tests, ...sections.read].map(cardParagraph).join('') + groups + sections.kept.map(cardParagraph).join('');
  const technical = tag('details', '<summary>Technical details</summary>' + paragraphs([...sections.attempts, ...sections.technical])
    + links(card).map((link) => tag('p', htmlCell(link))).join(''), ' class="technical"');
  return tag('details', tag('summary', htmlText(cardTitle(card, f))) + answer + technical, card.outcome === 'brings_back' ? ' class="card danger"' : ' class="card"');
}
function mdVitals(f: ReportFacts, s: Summary): string {
  return ['| Fact | Value |', '| --- | --- |', ...vitalSigns(f, s).map((row) => `| ${row.label} | ${markdownText(row.value, false, true)} |`)].join('\n');
}
function htmlVitals(f: ReportFacts, s: Summary): string {
  return tag('dl', vitalSigns(f, s).map((row) => tag('dt', html(row.label)) + tag('dd', htmlText(row.value))).join(''), ' class="vitals"');
}
function mdReady(facts: ReportFacts, s: Summary): string[] {
  if (s.canaryBlocked) return [];
  return ['## Pull these if you must', [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`,
    ...readyRows(facts).map((row) => `| ${row.map((cell) => mdCell(cell, true)).join(' | ')} |`)].join('\n'),
    ...(s.outcomes.ready === 0 ? ['No tested rollbacks are ready.'] : [])];
}
function mdSection(section: Section): string[] {
  const groups = section.confessions;
  if (groups === undefined) return ['## ' + section.title, ...(section.lines.length === 0 ? ['None recorded.'] : section.lines.map((value) => markdownText(value)))];
  return ['## ' + section.title, ...groups.warning.map((value) => markdownText(value)),
    ...groups.groups.map((group) => '**' + group.title + '**\n\n' + group.lines.map((value) => '- ' + markdownText(value)).join('\n')),
    ...groups.empty.map((value) => markdownText(value))];
}
function mdNumbers(s: Summary): string {
  return ['| Outcome | Changes |', '| --- | --- |', ...numberRows(s).map((row) => '| ' + row.map((value) => markdownText(value, false, true)).join(' | ') + ' |')].join('\n');
}
export function renderMarkdown(input: ReportFacts): string {
  const facts = normalizeReport(input);
  const s = summarize(facts);
  const title = line`${headline(facts, s)}`;
  const warning = topWarning(facts);
  const lines = [
    '# ' + markdownText(title), ...unfinished(facts).map((value) => markdownText(value)), ...drill(facts).map((value) => markdownText(value)),
    markdownText(specialSentence(s)), ...(plainText(warning) === '' ? [] : ['**' + markdownText(warning) + '**']), markdownText(controlSentence(s)),
    mdVitals(facts, s), '## The numbers', ...numberLines(s).map((value) => markdownText(value)), mdNumbers(s),
    ...mdReady(facts, s),
    ...sections(facts, s).flatMap(mdSection),
    '## The cards', ...facts.cards.map((card) => mdCard(card, facts)),
    '## How to check this report', ...checking(facts).map((value) => markdownText(value, true)),
  ];
  return lines.join('\n\n') + '\n';
}
function htmlTable(f: ReportFacts): string {
  const head = tag('thead', tag('tr', headers.map((header) => tag('th', html(header), ' scope="col"')).join('')));
  const rows = readyRows(f).map((row) => tag('tr', row.map((cell, index) => tag('td', index === 3 ? tag('code', htmlCell(cell), ' class="undo"') : htmlCell(cell),
    ' data-label="' + html(headers[index] ?? '') + '"')).join(''))).join('');
  return tag('div', tag('table', '<caption class="sr-only">Ready rollbacks</caption>' + head + tag('tbody', rows), ' class="ready-table"'), ' class="table-box"');
}
function bigNumbers(s: Summary): string {
  if (s.canaryBlocked) return '';
  const numbers = [[String(s.outcomes.ready), s.outcomes.ready === 1 ? 'tested rollback' : 'tested rollbacks'], [String(s.readyBeyondGit), 'of these Git could not do'], [String(s.matches) + ' of ' + String(s.controls), "matched Git's own undo"]];
  return tag('div', numbers.map(([count, label]) => tag('div', tag('strong', html(String(count))) + html(String(label)), ' class="number"')).join(''), ' class="numbers"');
}
function htmlSection(section: Section): string {
  const groups = section.confessions;
  const lines = section.lines.length === 0 ? [line`None recorded.`] : section.lines;
  const body = groups === undefined ? paragraphs(lines)
    : paragraphs(groups.warning) + groups.groups.map((group) => tag('p', tag('strong', html(group.title)))
      + tag('ul', group.lines.map((value) => tag('li', htmlText(value))).join(''), ' class="confessions"')).join('') + paragraphs(groups.empty);
  return tag('section', tag('h2', html(section.title)) + body, section.title === 'Do not pull these' && section.lines.length > 0 ? ' class="danger"' : '');
}
function htmlSections(f: ReportFacts, s: Summary): string {
  return sections(f, s).map(htmlSection).join('');
}
function htmlNumbers(s: Summary): string {
  const head = '<thead><tr><th scope="col">Outcome</th><th scope="col">Changes</th></tr></thead>';
  const body = numberRows(s).map((row) => tag('tr', row.map((value, index) => tag(index === 0 ? 'th' : 'td', htmlText(value), index === 0 ? ' scope="row"' : '')).join(''))).join('');
  return tag('table', head + tag('tbody', body), ' class="outcomes"');
}
function htmlReady(facts: ReportFacts, s: Summary): string {
  if (s.canaryBlocked) return '';
  return '<h2>Pull these if you must</h2>' + htmlTable(facts) + (s.outcomes.ready === 0 ? '<p>No tested rollbacks are ready.</p>' : '');
}
export function renderHtml(input: ReportFacts): string {
  const facts = normalizeReport(input);
  const s = summarize(facts);
  const title = headline(facts, s);
  const head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + tag('title', html(title)) + tag('style', style);
  const danger = facts.canary.result !== 'rejected' || s.outcomes.brings_back + s.outcomes.tangled > 0;
  const warning = topWarning(facts);
  const warningClass = danger ? ' class="danger"' : '';
  const body = tag('h1', html(title)) + paragraphs(unfinished(facts)) + paragraphs(drill(facts)) + paragraphs([specialSentence(s)])
    + (plainText(warning) === '' ? '' : tag('p', tag('strong', htmlText(warning)), warningClass))
    + paragraphs([controlSentence(s)]) + htmlVitals(facts, s) + bigNumbers(s)
    + htmlReady(facts, s)
    + '<h2>The numbers</h2>' + paragraphs(numberLines(s)) + htmlNumbers(s) + htmlSections(facts, s) + '<h2>The cards</h2>' + facts.cards.map((card) => htmlCard(card, facts)).join('')
    + '<h2>How to check this report</h2>' + paragraphs(checking(facts), true);
  return '<!doctype html>\n' + tag('html', tag('head', head) + tag('body', tag('main', body)), ' lang="en"') + '\n';
}
