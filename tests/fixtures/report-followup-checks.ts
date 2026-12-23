import assert from 'node:assert/strict';
import { renderHtml, renderMarkdown } from '../../src/report/index.js';
import { emptyNight, fullNight, makeCard } from './report-night.js';

export const followupChecks = {
  waitingLinks(): void {
    const allowed = ['https://github.com/harbor/web/pull/1', 'https://sonarcloud.io/summary?id=web&pullRequest=1',
      'https://sonarqube.us/summary?id=web&pullRequest=1', 'https://sonarqube.au/summary?id=web&pullRequest=1'];
    for (const url of allowed) {
      const card = makeCard(1, 'ready', { pull: { number: 1, url, draft: false },
        sonar: { gate: 'OK', newLines: 1, issues: [], url } });
      const facts = { ...emptyNight(), cards: [card] };
      for (const render of [renderHtml, renderMarkdown]) {
        const output = render(facts);
        assert.ok(output.includes(url.replace(/&/gu, render === renderHtml ? '&amp;' : '&')));
        assert.ok(output.includes('1 change without a result'));
        assert.ok(!output.includes('class="card"'));
        assert.ok(output.includes('Pull request #1'));
        assert.ok(output.includes('SonarQube analysis'));
        assert.ok(!render({ ...facts, mode: 'drill' }).includes(url));
      }
    }
    for (const url of ['javascript:alert(1)', 'https://github.com.evil.invalid/a', 'https://user:secret@github.com/a']) {
      const card = makeCard(1, 'not_checked', { pull: { number: 1, url, draft: false },
        sonar: { gate: 'OK', newLines: 1, issues: [], url } });
      for (const render of [renderHtml, renderMarkdown]) {
        const output = render({ ...emptyNight(), cards: [card] });
        assert.ok(!output.includes(url));
        assert.ok(output.includes('Links are left out where their recorded destination is not allowed.'));
      }
    }
  },
  shortTimelineLabels(): void {
    const card = makeCard(1, 'ready');
    const instant = (minutes: number): string => new Date(Date.UTC(2026, 11, 22, 0, minutes)).toISOString();
    const facts = { ...fullNight(), utcOffsetMinutes: 330, started: instant(36), ended: instant(55), cards: [card],
      spans: [{ name: card.name, from: instant(40), to: instant(50) }], restarts: [], outages: [] };
    const output = renderHtml(facts);
    for (const label of ['06:06', '06:10', '06:25']) assert.ok(output.includes('>' + label + '</text>'));
    assert.ok(!output.includes('>06:00</text>'));
    const svg = output.split('<svg')[1]?.split('</svg>')[0] ?? '';
    const width = Number(/min-width:(\d+)px/u.exec(svg)?.[1]);
    const labels = Array.from(svg.matchAll(/<text x="([\d.]+)%"[^>]*text-anchor="([^"]+)"/gu), match => {
      const at = Number(match[1]) / 100 * width;
      const centeredOffset = match[2] === 'end' ? 36 : 18;
      const left = at - (match[2] === 'start' ? 0 : centeredOffset);
      return { left, right: left + 36 };
    });
    labels.slice(1).forEach((label, index) => { assert.ok(label.left - (labels[index]?.right ?? Infinity) >= 8); });
    const table = renderMarkdown(facts).split('## The night, hour by hour\n\n')[1]?.split('\n\n')[0] ?? '';
    assert.deepEqual(table.split('\n'), ['| Hour | Changes finished | Of these ready | What else happened |',
      '| --- | --- | --- | --- |', '| 2026-12-22 06:00 | 1 | 1 |  |']);
  },
};
