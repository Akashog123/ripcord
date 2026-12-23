import { describe, expect, it } from 'vitest';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { markdown } from '../src/report/text.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

describe('plain-text Markdown readability', () => {
  it.each([
    '#7385 (CVE-2026-12345 comes back)',
    'Mina & Ravi @someone owner/repo#123',
    'src/request_parser.ts: a-b.c/d',
    'a__b and a_b',
    'inside # heading - item 1. item',
  ])('leaves harmless text readable: %s', (value) => {
    expect(markdown(value)).toBe(value);
  });
  it.each([
    ['[x](javascript:alert(1))', '\\[x\\](javascript:alert(1))'],
    ['`code` *bold*', '\\`code\\` \\*bold\\*'],
    ['<script>alert(1)</script>', '\\<script>alert(1)\\</script>'],
    ['_word_ __word__', '\\_word\\_ \\_\\_word\\_\\_'],
    ['# heading', '\\# heading'],
    ['## heading', '\\## heading'],
    ['- item', '\\- item'],
    ['+ item', '\\+ item'],
    ['1. item', '1\\. item'],
    ['1) item', '1\\) item'],
    ['> quote', '\\> quote'],
    ['---', '\\---'],
    ['&lt;script&gt;', '&amp;lt;script&amp;gt;'],
  ])('escapes active syntax without changing its text: %s', (value, expected) => {
    expect(markdown(value)).toBe(expected);
  });
  it('escapes pipes only inside table cells, including code-like addresses', () => {
    expect(markdown('a|b')).toBe('a|b');
    expect(markdown('a|b', true)).toBe('a\\|b');
    const value = markdown('https://example.com/a|b', true);
    expect(value).toContain('\\|');
    expect(value).not.toContain('https://');
  });
  it.each(['https://example.com/path?a=1&b=2', 'www.example.com', 'person@example.com'])(
    'prevents autolinking an address with readable inline code: %s', (address) => {
      expect(markdown('See ' + address + ' now')).toBe('See `' + address + '` now');
      const withTicks = markdown('`log` ' + address);
      expect(withTicks).not.toContain(address);
      expect(withTicks).toContain('\\`log\\`');
      expect(withTicks).not.toContain('\u200b');
    },
  );
  it('shows line injection and direction controls as text and preserves joined emoji', () => {
    expect(markdown('a\r\n# forged\u0000\u202e\u2066\t👩‍💻')).toBe('a\\r\\n# forged\\u0000\\u202e\\u2066\t👩‍💻');
  });
  it('keeps Markdown syntax out of raw HTML card blocks', () => {
    const card = makeCard(1, 'ready', { title: '</summary><script>bad</script>', attempts: [
      { number: 1, result: 'failed', step: 'suite', why: '<script>bad</script> [x](javascript:bad)', minutes: 1 },
    ] });
    const text = renderMarkdown({ ...fullNight(), cards: [card] });
    expect(text).toContain('&lt;/summary>&lt;script>bad&lt;/script>');
    expect(text).toContain('<summary>Technical details</summary>\n\n**How it was made**\n\nAttempt 1 failed at the full suite');
    expect(text).not.toContain('<p><small>');
    expect(text).not.toMatch(/(?<!\\)<script>/u);
    expect(text).toContain('\\[x\\](javascript:bad)');
  });
  it('prints the comparison once and leaves ordinary report text free of entities', () => {
    const facts = fullNight();
    const text = renderMarkdown(facts);
    expect(text).not.toContain('&#');
    expect(text).toContain('Do not undo #7385 Reject encoded traversal in static files: a known flaw comes back, CVE-2026-12345.');
    expect(text.split("Tirion matched Git's exact undo")).toHaveLength(2);
    expect(renderHtml(facts).split('Tirion matched Git&#39;s exact undo')).toHaveLength(2);
  });
});
