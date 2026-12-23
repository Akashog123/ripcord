import { expect, it } from 'vitest';
import { dateFlaws, recentAdvisories } from '../src/changes/published.js';
import { advisory, advisoryChange } from './fixtures/advisories.js';

const day = 86_400_000;
const published = Date.parse(advisory().published_at);
const dated = (days: number) => new Date(published - days * day).toISOString();

it.each([0, 1, 14])('flags a direct commit %i days before publication', days => {
  const direct = advisoryChange(1, { pr: null, merge: false, date: dated(days) });
  expect(dateFlaws([direct, advisoryChange(2)], [advisory()]).get(direct.name)).toBe(advisory().ghsa_id);
});

it.each([15, 28, -1])('leaves a direct commit %i days before publication free', days => {
  const direct = advisoryChange(1, { pr: null, merge: false, date: dated(days) });
  expect(dateFlaws([direct, advisoryChange(2)], [advisory()]).size).toBe(0);
});

it.each([2, 35, -1])('does not date-match a normal pull request %i days before publication', days => {
  const pull = advisoryChange(1, { date: dated(days), title: 'fix(validation): case-normalize header schemas with a registered $id (#7183)' });
  expect(dateFlaws([pull], [advisory()]).size).toBe(0);
});

it('does not infer anything from missing pull requests in a repository without them', () => {
  const changes = [0, 1, 2].map((days, index) => advisoryChange(index, { pr: null, merge: false, date: dated(days) }));
  expect(dateFlaws(changes, [advisory()]).size).toBe(0);
  expect(dateFlaws([...changes, advisoryChange(3)], [advisory()]).size).toBe(0);
});

it('keeps existing evidence, excludes merges and withdrawn advisories, and joins every id in the window', () => {
  const direct = advisoryChange(1, { pr: null, merge: false, date: dated(1) });
  const known = advisoryChange(2, { pr: null, merge: false, flaw: 'CVE-2020-8192', flawFrom: 'message' });
  const merge = advisoryChange(3, { pr: null, merge: true });
  const changes = [direct, known, merge, advisoryChange(4), advisoryChange(5), advisoryChange(6)];
  const advisories = [advisory(), advisory(2), advisory(3, { withdrawn_at: advisory().published_at })];
  expect([...dateFlaws(changes, advisories)]).toEqual([[direct.name, `${advisory().ghsa_id} or ${advisory(2).ghsa_id}`]]);
});

it('compares UTC days rather than the author offset date', () => {
  const direct = advisoryChange(1, { pr: null, merge: false, date: '2026-12-17T02:00:00+05:30' });
  const entry = advisory(1, { published_at: '2026-12-16T22:00:00Z' });
  expect(dateFlaws([direct, advisoryChange(2)], [entry]).get(direct.name)).toBe(entry.ghsa_id);
});

it.each(['types/route.d.ts', 'types/route.d.mts', 'types/route.d.cts'])('excludes declarations without runtime code: %s', file => {
  const direct = advisoryChange(1, { pr: null, merge: false, date: dated(1) });
  direct.files = { ...direct.files, source: [file] };
  expect(dateFlaws([direct, advisoryChange(2)], [advisory()]).size).toBe(0);
  direct.files.source.push('lib/router.js');
  expect(dateFlaws([direct, advisoryChange(2)], [advisory()]).get(direct.name)).toBe(advisory().ghsa_id);
});

it('retains the 180-day boundary relative to the oldest change and skips an empty list', () => {
  const changes = [advisoryChange(1, { date: dated(0) }), advisoryChange(2, { date: dated(10) })];
  const entries = [advisory(1, { published_at: dated(190) }), advisory(2, { published_at: dated(191) }), advisory(3)];
  expect(recentAdvisories(entries, changes).map(entry => entry.ghsa_id)).toEqual([entries[0]?.ghsa_id, entries[2]?.ghsa_id]);
  expect(recentAdvisories(entries, [])).toEqual([]);
});
