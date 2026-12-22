import { expect, test } from 'vitest';
import { cardSections } from '../src/report/card.js';
import { normalize } from '../src/report/normalize.js';
import { warningLines } from '../src/report/wording.js';
import { plainText } from '../src/report/presentation.js';
import { renderHtml, renderMarkdown } from '../src/report/index.js';
import { fullNight, makeCard } from './fixtures/report-night.js';

const explanation = 'the one this security fix closed (GitHub merged it from a private advisory fork)';

test.each(['Merge commit from fork', 'GHSA-xxxx-xxxx-xxxx', null])('explains the known flaw %s in warnings and cards without changing it', flaw => {
  const card = makeCard(1, 'brings_back', { pr: flaw === 'GHSA-xxxx-xxxx-xxxx' ? 1234 : null,
    commit: '6866f50c18' + 'a'.repeat(30), title: 'Security fix', flaw });
  const facts = { ...fullNight(), cards: [card] };
  const description = flaw === 'Merge commit from fork' ? explanation : flaw;
  const label = card.pr === null ? '6866f50c18' : '#1234';
  expect(warningLines(facts).map(value => plainText(value))).toEqual([
    `Do not undo ${label} Security fix: a known flaw comes back${description === null ? '' : ', ' + description}.`,
  ]);
  const answer = cardSections(card, normalize(facts)).answer.map(value => plainText(value));
  if (description === null) expect(answer.join(' ')).not.toContain('Known flaw:');
  else expect(answer).toContain('Known flaw: ' + description);
  for (const render of [renderMarkdown, renderHtml]) {
    expect(render(facts)).not.toContain('Merge commit from fork');
    expect(render(facts)).toContain('a known flaw comes back');
  }
  expect(card.flaw).toBe(flaw);
});

test.each(['Merge commit from fork', 'GHSA-xxxx-xxxx-xxxx', null])('explains a dependency that brings back %s', flaw => {
  const blocked = makeCard(1, 'brings_back', { flaw });
  const card = makeCard(2, 'tangled', { blockedBy: [{ commit: blocked.commit, title: blocked.title, pr: blocked.pr }] });
  const facts = { ...fullNight(), cards: [blocked, card] };
  const detail = flaw === 'Merge commit from fork' ? explanation : flaw;
  expect(warningLines(facts).map(value => plainText(value))[1]).toContain(
    `That brings back a known flaw${detail === null ? '' : ', ' + detail}, so keep both.`);
});
