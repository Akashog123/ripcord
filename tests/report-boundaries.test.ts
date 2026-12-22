import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import { html, markdown } from '../src/report/text.js';
import { emptyNight, fullNight, makeCard } from './fixtures/report-night.js';

describe('reviewed report boundaries', () => {
  it.each(['_', '1', '\\', '\u0000', '\r', '\n'])(
    'neutralizes repository addresses after %j', (prefix) => {
      for (const address of ['https://evil.example/x', 'http://evil.example/x', 'ftp://evil.example/x', 'www.evil.example']) {
        const text = markdown(prefix + address + '_');
        expect(text).toContain('`' + address + '_`');
        expect(text).not.toMatch(/(?<!\\)(?:\\\\)*\\`/u);
      }
    },
  );
  it('doubles a backslash that would escape the generated code span', () => {
    expect(markdown('\\https://evil.example/x')).toBe('\\\\`https://evil.example/x`');
    expect(markdown('_www.evil.example_')).toBe('\\_`www.evil.example_`');
    expect(markdown('_https://evil.example/x_')).toBe('\\_`https://evil.example/x_`');
  });
  it.each(['># forged', '>>nested', '>text', '   ># forged'])(
    'escapes quotes even without a following space: %s', (text) => {
      expect(markdown(text)).toBe(text.replace('>', '\\>'));
    },
  );
  it('shows CR and LF in HTML evidence instead of creating apparent report lines', () => {
    const value = 'original\r\nSonarQube: OK.';
    const card = makeCard(1, 'gave_up', {
      noticed: [{ file: 'test.ts', name: value }],
      inspector: { verdict: 'objection', text: value, withdrawn: null, sawWholeDiff: true },
    });
    const report = renderHtml({ ...fullNight(), cards: [card] });
    expect(html(value)).toBe('original\\r\\nSonarQube: OK.');
    expect(report).toContain('test.ts: original\\r\\nSonarQube: OK.');
    expect(report).toContain('<p>original\\r\\nSonarQube: OK.</p>');
    expect(report).not.toContain('&#13;');
    expect(report).not.toContain('&#10;');
  });
  it.each([null, '2026-12-22T06:00:00Z'])(
    'distinguishes no rollback submitted from unanswered SonarQube requests (%s)', (ended) => {
      const facts = { ...emptyNight(), ended };
      const expected = ended === null ? 'No rollback has reached SonarQube yet.' : 'No rollback reached SonarQube.';
      for (const render of [renderMarkdown, renderHtml]) {
        expect(render(facts)).toContain(expected);
        const card = makeCard(1, 'not_checked', { attempts: [
          { number: 1, result: 'stopped', step: 'sonar', why: null, minutes: 1 },
        ] });
        const unanswered = render({ ...facts, cards: [card] });
        expect(unanswered).toContain('SonarQube has not answered for any finished change.');
        expect(unanswered).toContain('1 change has no SonarQube result.');
        expect(unanswered).not.toContain(expected);
      }
    },
  );
  it('confesses an unfinished change list even before anything was taken', () => {
    const facts = { ...emptyNight(), ended: null, scope: { taken: 0, left: {} } };
    for (const render of [renderMarkdown, renderHtml]) {
      const text = render(facts);
      expect(text).toContain('The list of changes was not complete when this report was written.');
      expect(text).not.toMatch(/Nothing to confess about:[^\n<]*what we did not check/u);
      expect(render({ ...facts, ended: facts.plannedEnd })).not.toContain('The list of changes was not complete');
    }
  });
  it('preserves the crew withdrawal on cards and in confessions despite no_objection', () => {
    const card = makeCard(1, 'ready', { inspector: {
      verdict: 'no_objection', withdrawn: 'The newer guard is still present.', text: 'Reviewed again.', sawWholeDiff: true,
    } });
    const facts = { ...fullNight(), cards: [card] };
    const sentence = 'The inspector first objected, then took it back: The newer guard is still present.';
    expect(renderCard(card, facts)).toContain(sentence);
    for (const render of [renderMarkdown, renderHtml]) {
      const text = render(facts);
      expect(text.split(sentence)).toHaveLength(3);
      expect(text.indexOf(sentence)).toBeLessThan(text.indexOf('The cards'));
      expect(text.lastIndexOf(sentence)).toBeGreaterThan(text.indexOf('The cards'));
    }
  });
});
