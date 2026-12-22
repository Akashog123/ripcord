import type { CommitRef, ReportFacts } from './types.js';
import { commit, line, prose, verbatim, type Text } from './presentation.js';

export function knownChanges(facts: ReportFacts): (CommitRef & { name: string })[] {
  return [...facts.cards, ...(facts.changes ?? [])];
}
export function changeName(ref: { commit: string; pr: number | null }): Text {
  return ref.pr === null ? commit(ref.commit) : line`#${ref.pr}`;
}
export function reference(ref: CommitRef): Text {
  return line`${changeName(ref)} ${ref.title}`;
}
export function namedText(value: string, cards: readonly (CommitRef & { name: string })[]): Text {
  const parts = [];
  let end = 0;
  for (const match of value.matchAll(/(?<![\p{L}\p{N}/.\-])c-[a-fA-F\d]{10}(?![\p{L}\p{N}/.\-])/gu)) {
    parts.push(verbatim(value.slice(end, match.index)));
    const card = cards.find((card) => card.name === match[0]);
    parts.push(...(card === undefined ? line`${match[0]}` : reference(card)).parts);
    end = match.index + match[0].length;
  }
  return { parts: [...parts, verbatim(value.slice(end))] };
}
export function narrative(value: string, cards: readonly (CommitRef & { name: string })[]): Text {
  return namedText(prose(value).value, cards);
}
