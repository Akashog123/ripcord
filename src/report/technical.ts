import { confessionDetails, confessions, uncheckedCards, uncheckedGroups } from './confessions.js';
import { summarize } from './summarize.js';
import { reference } from './names.js';
import { line } from './presentation.js';
import { outageText, restartText } from './timeline.js';
import { restartContext } from './restarts.js';
import type { Card, ReportFacts } from './types.js';
import type { CardFacts } from './normalize.js';
import { cardSections, technicalGroups } from './card.js';
import { htmlText, markdownText, plainText, type Text } from './presentation.js';
import { html } from './text.js';

export function reportTechnical(f: ReportFacts, format: 'html' | 'markdown'): string {
  const summary = summarize(f);
  const visible = new Set(confessions(f, summary).groups.flatMap(group => group.lines.map(value => plainText(value))));
  const unchecked = f.cards.filter(card => card.outcome === 'not_checked');
  const cardLists = new Set(uncheckedCards(f).map(value => plainText(value)));
  const groups = [
    { title: 'Not checked', lines: unchecked.length > 5 ? uncheckedGroups(f)
      .flatMap(({ heading, cards }) => [heading, ...cards.map(card => reference(card))]) : [] },
    { title: 'Outages', lines: f.outages.length > 3 ? f.outages.map(event => line`${outageText(f, event)}`) : [] },
    { title: 'Restarts', lines: f.restarts.length > 5 ? f.restarts.map(event => line`${restartContext(f, event)}; ${restartText(f, event)}`) : [] },
    ...confessionDetails(f, summary).map(group => ({ ...group, lines: group.lines.filter(value => !visible.has(plainText(value))
      && !(unchecked.length > 5 && group.title === 'What we did not check' && cardLists.has(plainText(value)))) })),
  ].filter(group => group.lines.length > 0);
  if (groups.length === 0) return '';
  const body = groups.map(group => format === 'html'
    ? '<h3>' + html(group.title) + '</h3>' + group.lines.map(detail).join('')
    : '### ' + group.title + '\n\n' + group.lines.map(value => '- ' + markdownText(value)).join('\n')).join('\n\n');
  return '<details class="report-technical technical"><summary>Technical details</summary>\n\n' + body + '\n\n</details>';
}
function detail(value: Text): string {
  const quote = plainText(value).startsWith("Tirion's words");
  const tag = quote ? 'blockquote' : 'p';
  return '<' + tag + '>' + htmlText(value) + '</' + tag + '>';
}
export function technicalHtml(card: Card, facts: CardFacts): string {
  const groups = technicalGroups(card, facts).filter((group) => group.lines.length > 0);
  const missing = cardSections(card, facts).technical.filter((value) => plainText(value).startsWith('Not recorded:'));
  return '<dl class="evidence">' + groups.map((group) => '<dt>' + html(group.title) + '</dt><dd>'
    + group.lines.map(detail).join('') + '</dd>').join('') + '</dl>' + missing.map(detail).join('');
}
export function technicalMarkdown(card: Card, facts: CardFacts): string {
  const groups = technicalGroups(card, facts).filter((group) => group.lines.length > 0);
  const missing = cardSections(card, facts).technical.filter((value) => plainText(value).startsWith('Not recorded:'));
  return [...groups.map((group) => '**' + group.title + '**\n\n' + group.lines.map((value) =>
    (plainText(value).startsWith("Tirion's words") ? '> ' : '') + markdownText(value)).join('\n\n')),
  ...missing.map((value) => markdownText(value))].join('\n\n');
}
export function htmlTests(tests: Text[]): string {
  const first = tests[0];
  if (first === undefined) return '';
  if (plainText(first) !== 'Tests that notice this undo:') return tests.map(detail).join('');
  return '<p>Tests that notice this undo:</p><ul>' + tests.slice(1).map((value) => '<li>' + htmlText(value) + '</li>').join('') + '</ul>';
}
