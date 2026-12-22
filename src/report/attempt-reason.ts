export function attemptReason(why: string | null, number: number): string | null {
  if (why === null) return null;
  const prefix = new RegExp(`^attempt ${String(number)} failed[.:]\\s*`, 'iu');
  let text = why.trim();
  while (prefix.test(text)) text = text.replace(prefix, '');
  return text;
}
