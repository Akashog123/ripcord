import { mask } from './test-blocks.js';

export interface FileRow { text: string; line: number; depth: number; code: boolean; closing: boolean }

export function fileRows(text: string): FileRow[] {
  const rows = text.split('\n');
  const masked = mask(text).split('\n');
  let depth = 0;
  const result = rows.map((text, index) => {
    const code = masked[index] ?? '';
    const row = { text: text.trim(), line: index + 1, depth, code: !!code.replace(/,\s*$/u, '').trim(), closing: false };
    for (const char of code) {
      if (char === '{' || char === '[' || char === '(') depth++;
      else if (char === '}' || char === ']' || char === ')') depth--;
    }
    return row;
  });
  let next = '';
  for (let index = result.length - 1; index >= 0; index--) {
    const row = result[index];
    if (!row) continue;
    row.closing = /^[\]})]/u.test(next);
    if (row.text) next = row.text;
  }
  return result;
}

export function rowMatches(before: string, after: FileRow): boolean {
  return before === after.text || (!before.endsWith(',') && `${before},` === after.text)
    || (before.endsWith(',') && after.closing && before.slice(0, -1).trimEnd() === after.text);
}
