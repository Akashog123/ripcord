import { crewCapReason } from '../durable/crew-cap.js';

export function attemptReason(why: string | null, number: number): string | null {
  if (why === null) return null;
  const prefix = new RegExp(`^attempt ${String(number)} failed[.:]\\s*`, 'iu');
  let text = why.trim();
  while (prefix.test(text)) text = text.replace(prefix, '');
  return humanReason(text);
}

export function humanReason(text: string): string {
  return text.replaceAll(/(?:The crew call exceeded its reservation|the request to the crew costs more than the money set aside for one call)/giu, crewCapReason())
    .replaceAll(/Witness is damaged/giu, 'The full suite did not match the baseline')
    .replaceAll(/Witness is tangled/giu, 'The rollback broke tests of later changes')
    .replaceAll(/Witness is unclear/giu, 'could not get a clear test result')
    .replaceAll(/Lines of the change remain/giu, 'The rollback did not remove all of the original change');
}
