import { describe, expect, expectTypeOf, it } from 'vitest';
import { renderCard, renderHtml, renderMarkdown } from '../src/report/index.js';
import { htmlText, line, markdownText, plainText, prose, verbatim, type Prose, type Verbatim } from '../src/report/presentation.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

function decode(value: string): string {
  const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"' };
  return value.replace(/&#(\d+);/gu, (_, number: string) => String.fromCodePoint(Number(number)))
    .replace(/&(amp|lt|gt|quot);/gu, (_, name: string) => entities[name] ?? '')
    .replace(/\\([\\`*_[\]<>|#.+!~{}&()-])/gu, '$1');
}
function visible(value: string): string { return decode(value.replace(/(?<!\\)<[^<>]*>/gu, '')); }

describe('evidence is not prose', () => {
  it('makes prose and verbatim different types and only cleans prose', () => {
    expectTypeOf<Prose>().not.toEqualTypeOf<Verbatim>();
    const original = 'if (!a) b() — two  spaces\t`tick` <b> | @person';
    const evidence = line`${verbatim(original)}`;
    expect(plainText(evidence)).toBe(original);
    expect(decode(htmlText(evidence))).toBe(original);
    expect(decode(markdownText(evidence))).toBe(original);
    expect(plainText(line`${prose('Model — note!')}`)).toBe('Model, note.');
    expect(htmlText(evidence)).not.toContain('<b>');
    expect(markdownText(evidence)).toContain('@person');
  });

  it.each(['if (!a) b()', 'a -- b', 'two  spaces', 'a\tb', '`tick`', '<b>', 'a|b', 'title — remains!'])(
    'preserves repository, Git and test-run evidence: %s', (value) => {
      const card = makeCard(1, 'ready', {
        title: value, author: value, sentence: 'Model — note!',
        noticed: [{ file: value, name: value }], git: { state: 'conflict', conflicts: [value] },
        trace: { left: 0, added: [{ file: value, line: 3, text: value }], dropped: [], sameAsGit: null },
        attempts: [{ number: 1, result: 'failed', step: 'suite', why: value, minutes: 1 }],
        sonar: { gate: 'ERROR', newLines: 1, issues: [{ rule: 'rule', message: value, file: value, line: 3 }], url: '' },
      });
      const facts = { ...fullNight(), baseTitle: value, cards: [card] };
      const plain = renderCard(card, facts);
      const document = renderHtml(facts);
      const md = renderMarkdown(facts);
      for (const output of [plain, visible(document), visible(md)]) {
        expect(output).toContain(value);
        expect(output).toContain('Written by ' + value);
        expect(output).toContain('Tests that notice this undo:');
        expect(output).toContain(value + ': ' + value);
        expect(output).toContain('Read these lines in ' + value + ', new in this rollback:');
        expect(output).toContain('3: ' + value);
        expect(output).toContain('Attempt 1 failed at the full suite after 1 min: ' + value);
        expect(output).toContain('rule: ' + value + ' (' + value + ':3)');
        expect(output).toContain('Model, note.');
      }
      const table = md.split('## Pull these if you must')[1]?.split('## Do not pull these')[0] ?? '';
      const row = table.split('\n').find((entry) => entry.startsWith('| [#7381') || entry.startsWith('| #7381')) ?? '';
      expect(row.match(/(?<!\\)\|/gu)).toHaveLength(5);
      expect(row).toContain(markdownText(line`${value}`, false, true));
      expect(document).toContain('white-space:pre-wrap;tab-size:4');
    },
  );
});
