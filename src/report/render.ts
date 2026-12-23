import type { Card, ReportFacts } from './types.js';
import { cardSections, cardTitle } from './card.js';
import { summarize, type Summary } from './summarize.js';
import { allowedUrl, html } from './text.js';
import { htmlText, line, markdownText, plainText, type Text } from './presentation.js';
import { normalizeReport } from './normalize.js';
import { controlSentence, numberLines, numberRows, readyGroups, readyRows, sections, vitalSigns, type Cell, type Section } from './document.js';
import { style } from './style.js';
import { waitingHeadline } from '../crew/headline-text.js';
import { reportTechnical } from './technical.js';
import { specialSentence, topWarning, unfinished } from './wording.js';
import { technicalHtml, technicalMarkdown, htmlTests } from './technical.js';
import { htmlChecking, markdownChecking } from './checking.js';
import { cardAnchor, htmlTimeline, markdownTimeline } from './timeline.js';
import { htmlBigNumbers, markdownBigNumbers, masthead } from './overview.js';
import { narrative, reference } from './names.js';

const headers = ['Change', 'Git alone', 'Tests that notice', 'Undo it'];
function tag(name: string, body: string, attributes = ''): string {
  return `<${name}${attributes}>${body}</${name}>`;
}
function paragraphs(lines: Text[], full = false): string {
  return lines.map((line) => tag('p', htmlText(line, full))).join('');
}
function blockedHeadline(f: ReportFacts): string {
  if (f.canary.result === 'not_rejected') return 'SonarQube let our planted bug through; no rollbacks are ready';
  return f.ended === null ? 'SonarQube has not judged our planted bug yet, so nothing is called ready.'
    : 'SonarQube never judged our planted bug this night, so nothing is called ready.';
}
function headline(f: ReportFacts, s: Summary): string {
  // A generated headline cannot introduce unverified model numbers or names.
  const prefix = f.mode === 'drill' ? 'DRILL: ' : '';
  if (s.canaryBlocked) return prefix + blockedHeadline(f);
  const text = f.collectedHeadline ? f.headline : defaultHeadline(s);
  return prefix + text + (f.ended === null ? '; this night is still open' : '');
}
function defaultHeadline(s: Summary): string {
  return waitingHeadline(s.outcomes.ready, s.readyBeyondGit);
}
function drill(f: ReportFacts): Text[] {
  return f.mode === 'drill' ? [line`DRILL: Tirion, the models, GitHub and SonarQube were stand-ins.`] : [];
}
function mdCell(cell: Cell, table = false): string {
  if ('parts' in cell) return markdownText(cell, false, table);
  const url = allowedUrl(cell.url);
  return url === null ? markdownText(cell.label, false, table) : `[${markdownText(cell.label, false, table)}](<${url.replace(/>/gu, '%3E').replace(/</gu, '%3C')}>)`;
}
function htmlCell(cell: Cell): string {
  if ('parts' in cell) return htmlText(cell);
  const url = allowedUrl(cell.url);
  return url === null ? htmlText(cell.label) : tag('a', htmlText(cell.label), ' href="' + html(url) + '"');
}
function links(card: Card, f: ReportFacts): Cell[] {
  const result: Cell[] = [];
  if (f.mode === 'drill') return result;
  if (card.pull !== null && card.pull.url.trim()) result.push({ label: line`Pull request #${card.pull.number}`, url: card.pull.url });
  if (card.sonar !== null && card.sonar.url.trim()) result.push({ label: line`SonarQube analysis`, url: card.sonar.url });
  return result;
}
function mdCard(card: Card, f: ReportFacts): string {
  const sections = cardSections(card, f);
  const overview = [...sections.answer.map((value) => markdownText(value)),
    ...(sections.command === null ? [] : [markdownText(sections.command)])];
  const groups = sections.readGroups.map((group) => '#### ' + markdownText(line`${group.title}`) + '\n\n' + group.lines.map((value) => markdownText(value)).join('\n\n')
    + sourceCode(group, true) + ((group.items?.length ?? 0) === 0 ? '' : '\n\n' + (group.items ?? []).map(value => '- ' + markdownText(value)).join('\n')));
  const tests = sections.tests.length === 1 ? markdownText(sections.tests[0] ?? line``)
    : markdownText(sections.tests[0] ?? line``) + '\n\n' + sections.tests.slice(1).map((test) => '- ' + markdownText(test)).join('\n');
  const answer = [...overview, tests, ...sections.read.map((value) => markdownText(value)), ...groups, ...sections.kept.map((value) => markdownText(value))].join('\n\n');
  const technical = technicalMarkdown(card, f);
  const references = links(card, f).map((link) => mdCell(link));
  const title = markdownText(cardTitle(card, f)).replace(/\\</gu, '&lt;');
  return tag('details', '\n' + tag('summary', title) + '\n\n<a id="' + html(cardAnchor(card)) + '"></a>\n\n' + answer + '\n\n'
    + tag('details', '<summary>Technical details</summary>\n\n' + technical + '\n\n' + references.join('\n\n') + '\n\n', ' class="technical"') + '\n\n', ' class="card"');
}
function sourceCode(group: { code?: string[]; more?: number }, markdown = false): string {
  if (!group.code) return '';
  const rows = group.code.map(row => {
    const escaped = html(row);
    return markdown ? escaped.replace(/[\[\]`|*_@\\]/gu, character => `&#${String(character.codePointAt(0) ?? 0)};`) : escaped;
  });
  return '<pre><code>' + rows.join('\n') + '</code></pre>'
    + (group.more ? '<p>and ' + String(group.more) + ' more</p>' : '');
}
function cardParagraph(value: Text): string {
  const text = htmlText(value);
  const raw = plainText(value);
  const code = raw.startsWith('Read these lines: ') || raw.startsWith('npx ripcord undo ');
  return tag('p', code ? tag('code', text) : text);
}
function commandBox(command: Text): string {
  return tag('div', tag('code', htmlText(command)), ' class="command" tabindex="0"');
}
function htmlCard(card: Card, f: ReportFacts): string {
  const sections = cardSections(card, f);
  const groups = sections.readGroups.map((group) => tag('h3', html(group.title)) + group.lines.map(cardParagraph).join('') + sourceCode(group)
    + ((group.items?.length ?? 0) === 0 ? '' : tag('ul', (group.items ?? []).map(value => tag('li', htmlText(value))).join('')))).join('');
  const answer = sections.answer.map(cardParagraph).join('') + (sections.command === null ? '' : commandBox(sections.command))
    + htmlTests(sections.tests) + [...sections.read].map(cardParagraph).join('') + groups + sections.kept.map(cardParagraph).join('');
  const technical = tag('details', '<summary>Technical details</summary>' + technicalHtml(card, f)
    + links(card, f).map((link) => tag('p', htmlCell(link))).join(''), ' class="technical"');
  return tag('details', tag('summary', htmlText(cardTitle(card, f))) + '<a id="' + html(cardAnchor(card)) + '"></a>' + answer + technical, card.outcome === 'brings_back' ? ' class="card danger"' : ' class="card"');
}
function reportCards(f: ReportFacts): { full: Card[]; waiting: Card[] } {
  return { full: f.cards.filter(card => card.outcome !== 'not_checked' || card.attempts.length > 0),
    waiting: [...f.cards.filter(card => card.outcome === 'not_checked' && card.attempts.length === 0), ...(f.pendingCards ?? [])] };
}
function waitingLine(card: Card, f: ReportFacts): Text {
  return card.sentence.trim() ? line`${reference(card)}: ${narrative(card.sentence, [...f.cards, ...(f.pendingCards ?? [])])}` : reference(card);
}
function waitingCards(f: ReportFacts, format: 'html' | 'markdown'): string {
  const cards = reportCards(f).waiting;
  if (cards.length === 0) return '';
  const title = String(cards.length) + (cards.length === 1 ? ' change' : ' changes') + ' without a result';
  const rows = cards.map(card => {
    const anchor = '<a id="' + html(cardAnchor(card)) + '"></a>';
    const references = links(card, f).map(link => format === 'html' ? htmlCell(link) : mdCell(link));
    const suffix = references.length === 0 ? '' : ' · ' + references.join(' · ');
    return format === 'html' ? tag('li', anchor + htmlText(waitingLine(card, f)) + suffix) : '- ' + anchor + markdownText(waitingLine(card, f)) + suffix;
  });
  const body = format === 'html' ? tag('ul', rows.join('')) : '\n\n' + rows.join('\n') + '\n\n';
  return tag('details', tag('summary', title) + body, ' class="waiting-cards"');
}
function mdVitals(f: ReportFacts, s: Summary): string {
  return ['| Fact | Value |', '| --- | --- |', ...vitalSigns(f, s).map((row) => `| ${row.label} | ${markdownText(row.value, false, true)} |`)].join('\n');
}
function htmlVitals(f: ReportFacts, s: Summary): string {
  return tag('dl', vitalSigns(f, s).map((row) => tag('dt', html(row.label)) + tag('dd', htmlText(row.value))).join(''), ' class="vitals"');
}
function moreLabel(count: number): string { return String(count) + ' more that Git can undo by itself too'; }
function mdReadyTable(facts: ReportFacts, cards: Card[]): string {
  return [`| ${headers.join(' | ')} |`, `| ${headers.map(() => '---').join(' | ')} |`,
    ...readyRows(facts, cards).map((row) => `| ${row.map((cell) => mdCell(cell, true)).join(' | ')} |`)].join('\n');
}
function mdReady(facts: ReportFacts, s: Summary): string[] {
  if (s.canaryBlocked) return [];
  const groups = readyGroups(facts);
  return ['## Pull these if you must', ...(groups.first.length === 0 ? [] : [mdReadyTable(facts, groups.first)]),
    ...(groups.more.length === 0 ? [] : ['<details class="more-ready"><summary>' + moreLabel(groups.more.length) + '</summary>\n\n' + mdReadyTable(facts, groups.more) + '\n\n</details>']),
    ...(s.outcomes.ready === 0 ? ['No tested rollbacks are ready.'] : [])];
}
function mdSection(section: Section): string[] {
  const groups = section.confessions;
  if (groups === undefined) return [...(section.title === 'Do not pull these' ? ['<a id="do-not-pull-these"></a>'] : []), '## ' + section.title, ...(section.lines.length === 0 ? ['None recorded.'] : section.lines.map((value) => markdownText(value)))];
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
    markdownText(specialSentence(s, facts)),
    markdownBigNumbers(facts, s), markdownText(line`${masthead(facts)}`), ...markdownTimeline(facts), ...(plainText(warning) === '' ? [] : [facts.canary.result === 'rejected' ? '[**' + markdownText(warning) + '**](#do-not-pull-these)' : '**' + markdownText(warning) + '**']), markdownText(controlSentence(s)),
    ...mdReady(facts, s),
    ...sections(facts, s).flatMap(mdSection),
    '## The numbers', ...numberLines(s).map((value) => markdownText(value)), mdNumbers(s), mdVitals(facts, s), reportTechnical(facts, 'markdown'),
    '## The cards', ...reportCards(facts).full.map((card) => mdCard(card, facts)), waitingCards(facts, 'markdown'),
    '## How to check this report', ...markdownChecking(facts),
  ];
  return lines.join('\n\n') + '\n';
}
function htmlTable(f: ReportFacts, cards: Card[]): string {
  const head = tag('thead', tag('tr', headers.map((header) => tag('th', html(header), ' scope="col"')).join('')));
  const rows = readyRows(f, cards).map((row) => tag('tr', row.map((cell, index) => tag('td', index === 3 ? tag('code', htmlCell(cell), ' class="undo"') : htmlCell(cell),
    ' data-label="' + html(headers[index] ?? '') + '"')).join(''))).join('');
  return tag('div', tag('table', '<caption class="sr-only">Ready rollbacks</caption>' + head + tag('tbody', rows), ' class="ready-table"'), ' class="table-box"');
}
function htmlSection(section: Section): string {
  const groups = section.confessions;
  const lines = section.lines.length === 0 ? [line`None recorded.`] : section.lines;
  const body = groups === undefined ? paragraphs(lines)
    : paragraphs(groups.warning) + groups.groups.map((group) => tag('p', tag('strong', html(group.title)))
      + tag('ul', group.lines.map((value) => tag('li', htmlText(value))).join(''), ' class="confessions"')).join('') + paragraphs(groups.empty);
  return tag('section', tag('h2', html(section.title)) + body, section.title === 'Do not pull these' && section.lines.length > 0 ? ' class="danger" id="do-not-pull-these"' : '');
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
  const groups = readyGroups(facts);
  return '<h2>Pull these if you must</h2>' + (groups.first.length === 0 ? '' : htmlTable(facts, groups.first))
    + (groups.more.length === 0 ? '' : tag('details', tag('summary', moreLabel(groups.more.length)) + htmlTable(facts, groups.more), ' class="more-ready"'))
    + (s.outcomes.ready === 0 ? '<p>No tested rollbacks are ready.</p>' : '');
}
export function renderHtml(input: ReportFacts): string {
  const facts = normalizeReport(input);
  const s = summarize(facts);
  const title = headline(facts, s);
  const head = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' + tag('title', html(title)) + tag('style', style);
  const danger = facts.canary.result !== 'rejected' || s.outcomes.brings_back + s.outcomes.tangled > 0;
  const warning = topWarning(facts);
  const warningClass = danger ? ' class="danger"' : '';
  const warningText = facts.canary.result === 'rejected' ? tag('a', htmlText(warning), ' href="#do-not-pull-these"') : htmlText(warning);
  const body = '<header><p class="brand">' + (facts.mode === 'drill' ? 'DRILL ' : '') + 'RIPCORD <span>' + html(masthead(facts)) + '</span></p>'
    + tag('h1', html(title)) + paragraphs(unfinished(facts)) + paragraphs(drill(facts)) + paragraphs([specialSentence(s, facts)])
    + htmlBigNumbers(facts, s) + '</header>'
    + (plainText(warning) === '' ? '' : tag('p', tag('strong', warningText), warningClass))
    + paragraphs([controlSentence(s)]) + htmlTimeline(facts)
    + htmlReady(facts, s)
    + htmlSections(facts, s) + reportTechnical(facts, 'html') + '<h2>The numbers</h2>' + paragraphs(numberLines(s)) + htmlNumbers(s) + htmlVitals(facts, s) + '<h2>The cards</h2>' + reportCards(facts).full.map((card) => htmlCard(card, facts)).join('') + waitingCards(facts, 'html')
    + '<h2>How to check this report</h2>' + htmlChecking(facts);
  return '<!doctype html>\n' + tag('html', tag('head', head) + tag('body', tag('main', body)), ' lang="en"') + '\n';
}
