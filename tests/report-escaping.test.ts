import { describe, expect, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import { allowedUrl, duration, money, utc } from '../src/report/text.js';
import { emptyNight, fullNight, makeCard } from './fixtures/report-night.js';

const hostile = '| `code` <script>alert("x")</script> [x](javascript:alert(1)) @someone\r\n## forged\u0000\u202e\u2066 \u{1f680} \u2014 safe guaranteed proven!';

describe('repository text boundaries', () => {
  it('escapes hostile titles, authors, filenames, test names, messages and summaries', () => {
    const card = makeCard(1, 'ready', {
      title: hostile, author: hostile, sentence: hostile, flaw: hostile, releasedIn: hostile,
      noticed: [{ file: hostile, name: hostile }],
      trace: { left: 0, added: [{ file: hostile, line: 1, text: hostile }], dropped: [{ commit: hostile, title: hostile, pr: null, lines: 1 }], sameAsGit: false },
      inspector: { withdrawn: null, verdict: 'ignored', text: hostile, sawWholeDiff: false },
      sonar: { gate: 'ERROR', newLines: null, issues: [{ rule: hostile, message: hostile, file: hostile, line: null }], url: 'javascript:alert(1)' },
      final: 'e'.repeat(40),
      pull: { number: 1, url: 'https://github.com.evil.invalid/" onclick="bad', draft: false },
    });
    const facts = { ...fullNight(), cards: [card], baseTitle: hostile, sentence: hostile, confessions: [{ kind: 'step-result', item: card.name, at: 'invalid', text: hostile }] };
    const md = renderMarkdown(facts);
    const document = renderHtml(facts);
    expect(renderCard(card, facts)).toContain(hostile.replace('\r\n', '\\r\\n')
      .replace('\u0000', '\\u0000').replace('\u202e', '\\u202e').replace('\u2066', '\\u2066'));
    expect(md).toContain('@someone\\r\\n## forged\\u0000\\u202e\\u2066');
    expect(document).toContain('@someone\\r\\n');
    expect(document).toContain('— safe guaranteed proven!');
    for (const text of [md, document]) {
      expect(text).not.toContain('\n## forged');
      expect(text).not.toMatch(/(?<!\\)<script>/u);
    }
    expect(md).toContain(String.raw`\| \`code\` \<script>`);
    expect(md).not.toContain('[x](javascript:');
    expect(md).not.toMatch(/(?<!\\)<script>/u);
    expect(document).not.toMatch(/<script|onclick=|href="javascript:|href="https:\/\/github\.com\.evil/gu);
    expect(document).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(document).toContain('Links are left out where their recorded destination is not allowed.');
    expect(document.match(/Links are left out/gu)).toHaveLength(1);
    expect(document).not.toContain('link withheld');
    const table = md.split('## Pull these if you must')[1]?.split('## Do not pull these')[0] ?? '';
    const row = table.split('\n').find((line) => line.startsWith('| #7381')) ?? '';
    expect(row.match(/(?<!\\)\|/gu)).toHaveLength(5);
    expect(row).toContain(String.raw`\| \`code\` \<script>`);
    expect(row).toContain('npx ripcord undo ' + String(card.pr));
  });

  it.each([
    'http:' + '//github.com/a/b', 'https://evil.invalid/a', '//github.com/a',
    'https://github.com.evil.invalid/a', 'https://github.com@evil.invalid/a',
    'https://user:secret@github.com/a', 'https://sonarcloud.io.evil.invalid/', 'https://sonarqube.us.evil.invalid/', 'https://github.com:444/a',
    'javascript:alert(1)', 'data:text/html,test', 'https://github.com/\u202etest',
    'https://github.com/\npath', 'not a URL',
  ])('withholds a disallowed link: %s', (url) => {
    expect(allowedUrl(url)).toBeNull();
    const card = makeCard(1, 'ready', { pull: { number: 1, url, draft: false } });
    expect(renderHtml({ ...emptyNight(), cards: [card] })).not.toContain('href="' + url + '"');
  });

  it.each(['https://github.com/harbor/web/pull/1', 'https://sonarcloud.io/summary?id=web&pullRequest=1',
    'https://sonarqube.us/summary?id=web&pullRequest=1', 'https://sonarqube.au/summary?id=web&pullRequest=1'])('keeps an allowed link: %s', (url) => {
    expect(allowedUrl(url)).toBe(url);
    const card = makeCard(1, 'ready', { pull: { number: 1, url, draft: false } });
    expect(renderHtml({ ...emptyNight(), cards: [card] })).toContain(url.replace(/&/gu, '&amp;'));
  });

  it('uses minutes in UTC and says unknown rather than inventing a time', () => {
    expect(utc('2026-05-02T05:15:59+02:00')).toBe('2026-05-02 03:15 UTC');
    expect(utc('bad date')).toBe('unknown');
    expect(utc(null)).toBe('unknown');
    expect(duration(134)).toBe('2 h 14 min');
    expect(duration(42)).toBe('42 min');
    expect(duration(38 / 60)).toBe('38 s');
    expect(duration(0)).toBe('0 min');
    expect(duration(60)).toBe('1 h');
    expect(duration(null)).toBe('unknown');
    expect(money(150_000)).toBe('$0.15');
    expect(money(0)).toBe('$0.00');
  });
});
