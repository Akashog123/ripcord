import type { Card, CommitRef, ReportFacts } from './types.js';
import { commit, line, prose, verbatim, type Text } from './presentation.js';

export function isChangeItem(item: string | null | undefined): boolean {
  return item?.split('/').at(-1)?.startsWith('c-') ?? false;
}
export function knownChanges(facts: ReportFacts): (CommitRef & { name: string })[] {
  return [...facts.cards, ...(facts.pendingCards ?? []), ...(facts.changes ?? [])];
}
export function commandTarget(card: Card, facts: { cards?: Card[]; pendingCards?: Card[]; changes?: ReportFacts['changes'] }): string {
  const known = [...(facts.cards ?? []), ...(facts.pendingCards ?? []), ...(facts.changes ?? [])];
  const unique = !known.some((other) => other.pr === card.pr && other.name !== card.name);
  return card.pr !== null && Number.isSafeInteger(card.pr) && card.pr > 0 && unique ? String(card.pr) : card.name;
}
export function changeName(ref: { commit: string; pr: number | null }): Text {
  return ref.pr === null ? commit(ref.commit) : line`#${ref.pr}`;
}
export function reference(ref: CommitRef): Text {
  const suffix = ref.pr === null ? '' : ' (#' + String(ref.pr) + ')';
  const title = suffix !== '' && ref.title.endsWith(suffix) ? ref.title.slice(0, -suffix.length) : ref.title;
  return line`${changeName(ref)} ${title}`;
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
