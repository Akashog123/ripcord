import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

const labels = ['Worked', 'Idle', 'Restarts', 'Changes looked at', 'Left out', 'Spend', 'Base', 'Shift', 'SonarQube test'];

describe('morning reading layout', () => {
  it('puts one fact on each definition-list row and Markdown table row', () => {
    const facts = fullNight();
    const document = renderHtml(facts);
    const list = /<dl class="vitals">([\s\S]*?)<\/dl>/u.exec(document)?.[1] ?? '';
    expect(Array.from(list.matchAll(/<dt>(.*?)<\/dt>/gu), (match) => match[1])).toEqual(labels);
    expect(list.match(/<dd>/gu)).toHaveLength(9);
    expect(list).toContain('<dd>2 h 14 min</dd>');
    expect(list).toContain('<dd>$1.14 estimated</dd>');
    expect(list).not.toContain(' | ');
    const table = renderMarkdown(facts).split('| Fact | Value |')[1]?.split('## The cards')[0] ?? '';
    for (const label of labels) expect(table).toContain('| ' + label + ' |');
    expect(table).not.toContain('\n\n|');
    expect(document).toContain('.vitals{display:grid;grid-template-columns:');
  });

  it('gives the four numbers standalone labels and an unbroken comparison on phones', () => {
    const document = renderHtml(fullNight());
    expect(document).toContain('<strong>2</strong>ready');
    expect(document).toContain('<strong>1</strong>Git could not do');
    expect(document).toContain('<strong>2 of 3</strong>same as Git&#39;s own undo');
    expect(document).toContain('.number strong{display:block;white-space:nowrap;overflow-wrap:normal;');
    expect(document).toContain('@media(max-width:400px)');
    expect(document).toContain('.number strong{font-size:1.25rem}');
    expect(document).toContain('<strong>$1.14</strong>spent (estimated)');
    expect(document.match(/class="number"/gu)).toHaveLength(4);
    expect(document.indexOf('<div class="numbers">')).toBeLessThan(document.indexOf('<dl'));
  });

  it('shortens every visible commit while preserving full ids in tooltips and the checking section', () => {
    const facts = fullNight();
    const document = renderHtml(facts);
    const [body = '', checks = ''] = document.split('<h2>How to check this report</h2>');
    const text = body.replace(/<[^<>]*>/gu, '');
    const [mdBody = '', mdChecks = ''] = renderMarkdown(facts).split('## How to check this report');
    const ids = [facts.base, ...facts.cards.flatMap((c) => [c.commit, ...(c.final === null ? [] : [c.final])])];
    for (const id of ids) {
      expect(text).not.toContain(id);
      expect(body).toContain('title="' + id + '"');
      expect(body).toContain('>' + id.slice(0, 10) + '</span>');
      expect(mdBody.replace(/<[^<>]*>/gu, '')).not.toContain(id);
      expect(checks).toContain(id);
      expect(mdChecks).toContain(id);
    }
    for (const ref of facts.cards.flatMap((card) => card.blockedBy)) {
      expect(text).toContain('#' + String(ref.pr) + ' ' + ref.title);
      expect(mdBody).toContain('#' + String(ref.pr) + ' ' + ref.title);
      expect(text).not.toContain(ref.commit);
      expect(checks).toContain(ref.commit);
      expect(mdChecks).toContain(ref.commit);
    }
    const card = makeCard(9, 'ready', { pr: null });
    const report = renderMarkdown({ ...facts, cards: [card] });
    const summary = /<summary>(.*?)<\/summary>/u.exec(report)?.[1] ?? '';
    expect(summary.split(card.commit.slice(0, 10))).toHaveLength(2);
    const plainBody = renderCard(card, facts).split('How to check this report')[0] ?? '';
    expect(plainBody).not.toContain(card.commit);
  });

  it('hides only the ready-table caption while preserving it for screen readers and print', () => {
    const document = renderHtml(fullNight());
    expect(document).toContain('<caption class="sr-only">Ready rollbacks</caption>');
    expect(document).toContain('clip-path:inset(50%)');
    expect(document).not.toContain('<caption aria-hidden=');
    expect(document).not.toContain('<caption hidden');
    expect(document).toContain('details::details-content{display:block;content-visibility:visible}');
  });
});
