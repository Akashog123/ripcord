import type { PublishedAdvisory } from '../github/github.js';
import type { Change } from './history.js';

const day = 86_400_000;
const utcDay = (date: string): number => Math.floor(Date.parse(date) / day);
export function recentAdvisories(advisories: PublishedAdvisory[], changes: Change[]): PublishedAdvisory[] {
  if (!changes.length) return [];
  const cutoff = Math.min(...changes.map(change => Date.parse(change.date))) - 180 * day;
  return advisories.filter(advisory => advisory.withdrawn_at === null && Date.parse(advisory.published_at) >= cutoff);
}

export function dateFlaws(changes: Change[], advisories: PublishedAdvisory[]): Map<string, string> {
  const result = new Map<string, string>();
  if (!changes.length || changes.filter(change => change.pr !== null).length * 2 < changes.length) return result;
  for (const change of changes) {
    if (change.flaw !== null || change.pr !== null || change.merge) continue;
    if (change.files.source.every(file => /\.d\.(?:ts|mts|cts)$/u.test(file))) continue;
    const date = utcDay(change.date);
    const ids = advisories.filter(advisory => {
      const distance = utcDay(advisory.published_at) - date;
      return advisory.withdrawn_at === null && distance >= 0 && distance <= 14;
    }).map(advisory => advisory.ghsa_id);
    if (ids.length) result.set(change.name, [...new Set(ids)].join(' or '));
  }
  return result;
}
