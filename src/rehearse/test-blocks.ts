export interface TestBlock {
  key: string; name: string; start: number; end: number; line: number; text: string;
  protectedLines?: number[]; protectedRows?: { line: number; text: string }[];
}
export interface TestParts { prefix: TestBlock; blocks: TestBlock[] }
export interface Declaration { name: string; parents: string[]; occurrence: number; start: number; depth: number; suite: boolean; computed?: boolean }

function mask(text: string): string {
  const comments = String.raw`/\*[\s\S]*?\*/|//[^\n]*`;
  const double = String.raw`"(?:\\[\s\S]|[^"\\])*"`;
  const single = String.raw`'(?:\\[\s\S]|[^'\\])*'`;
  const template = '`(?:\\\\[\\s\\S]|[^`\\\\])*`';
  const regexp = String.raw`/(?:\\[^\n]|\[(?:\\[^\n]|[^\]\\\n])*\]|[^/[\\\n])+/[dgimsuvy]*`;
  return text.replace(new RegExp([comments, double, single, template, regexp].join('|'), 'gu'),
    value => value.replace(/[^\n\r]/g, ' '));
}

function callNames(text: string): Map<string, boolean> {
  const names = new Map([['test', false], ['it', false], ['describe', true], ['suite', true]]);
  for (const match of text.matchAll(/\b(test|it|describe|suite)\s+as\s+(\w+)/gu)) {
    if (match[1] && match[2]) names.set(match[2], names.get(match[1]) ?? false);
  }
  for (const match of text.matchAll(/import\s+(\w+)\s+from\s+['"]node:test['"]/gu)) {
    if (match[1]) names.set(match[1], false);
  }
  return names;
}

function decodeTitle(title: string): string {
  return title.replace(/\\(?:u([\da-f]{4})|x([\da-f]{2})|([\s\S]))/giu, (_, unicode: string | undefined, hex: string | undefined, char: string | undefined) => {
    if (unicode ?? hex) return String.fromCharCode(Number.parseInt(unicode ?? hex ?? '', 16));
    if (char === 'n') return '\n';
    if (char === 't') return '\t';
    if (char === 'r') return '\r';
    return char ?? '';
  });
}

function declaration(text: string, masked: string, index: number, names: Map<string, boolean>): { name: string; suite: boolean; computed: boolean } | null {
  if (index > 0 && /[\w.$]/u.test(masked[index - 1] ?? '')) return null;
  const call = /^\w+\.(test|it)\s*\(/u.exec(masked.slice(index))
    ?? /^(\w+)(?:\.(?:only|skip|todo|concurrent))*\s*\(/u.exec(masked.slice(index));
  if (!call?.[1] || !names.has(call[1])) return null;
  const title = /^\s*(['"`])((?:\\[\s\S]|[^\\])*?)\1/u.exec(text.slice(index + call[0].length));
  if (title?.[2] === undefined) return null;
  const computed = title[1] === '`' && title[2].includes('${');
  return { name: computed ? title[2] : decodeTitle(title[2]), suite: names.get(call[1]) ?? false, computed };
}

export function declaredTests(text: string): Declaration[] {
  const masked = mask(text);
  const names = callNames(text);
  const entries: Declaration[] = [];
  const containers: Declaration[] = [];
  const occurrences = new Map<string, number>();
  let depth = 0;
  for (let index = 0; index < masked.length; index++) {
    const char = masked[index];
    if (char === '}' || char === ')' || char === ']') depth--;
    const call = declaration(text, masked, index, names);
    if (call) {
      while (containers.length && (containers.at(-1)?.depth ?? 0) >= depth) containers.pop();
      const parents = containers.map(entry => entry.name);
      const key = JSON.stringify([...parents, call.name]);
      const occurrence = (occurrences.get(key) ?? 0) + 1;
      occurrences.set(key, occurrence);
      const prefix = /\b(?:await|return|void)\s*$/u.exec(masked.slice(0, index));
      const start = prefix ? prefix.index : index;
      const entry = { ...call, parents, occurrence, start, depth };
      entries.push(entry);
      containers.push(entry);
    }
    if (char === '{' || char === '(' || char === '[') depth++;
  }
  return entries;
}

export function declarationKey(test: Pick<Declaration, 'parents' | 'name' | 'occurrence'>): string {
  return JSON.stringify([...test.parents, test.name, test.occurrence]);
}

function callEnd(masked: string, start: number): number {
  let depth = 0;
  for (let index = masked.indexOf('(', start); index < masked.length; index++) {
    if (masked[index] === '(') depth++;
    if (masked[index] === ')' && --depth === 0) return masked[index + 1] === ';' ? index + 2 : index + 1;
  }
  return masked.length;
}

function wholeLine(text: string, start: number, end: number): { start: number; end: number } {
  const left = text.lastIndexOf('\n', start - 1) + 1;
  const newline = text.indexOf('\n', end);
  const right = newline < 0 ? text.length : newline;
  return !text.slice(left, start).trim() && !text.slice(end, right).trim()
    ? { start: left, end: newline < 0 ? right : right + 1 } : { start, end };
}

function guardBlock(text: string, start: number, end: number, key: string, name: string,
  children: { start: number; end: number }[]): TestBlock {
  const spans = children.map(child => wholeLine(text, child.start, child.end));
  let kept = '';
  let line = text.slice(0, start).split('\n').length;
  const protectedLines = new Set<number>();
  const rows = new Map<number, string>();
  for (let index = start; index < end; index++) {
    const char = text[index] ?? '';
    if (!spans.some(span => index >= span.start && index < span.end)) {
      kept += char;
      if (char !== '\n') rows.set(line, (rows.get(line) ?? '') + char);
      if (/\S/u.test(char)) protectedLines.add(line);
    }
    if (char === '\n') line++;
  }
  return { key, name, start, end, line: text.slice(0, start).split('\n').length,
    text: kept, protectedLines: [...protectedLines],
    protectedRows: [...rows].filter(([, text]) => text.trim()).map(([line, text]) => ({ line, text })) };
}

export function guardParts(text: string): TestParts {
  const masked = mask(text);
  const entries = declaredTests(text).map(entry => ({ ...entry, end: callEnd(masked, entry.start) }));
  const roots = entries.filter(entry => !entries.some(parent => parent.start < entry.start && parent.end >= entry.end));
  const blocks = entries.map(entry => guardBlock(text, entry.start, entry.end, declarationKey(entry), entry.name,
    entries.filter(child => child.start > entry.start && child.end < entry.end
      && child.parents.length === entry.parents.length + 1)));
  return { prefix: guardBlock(text, 0, text.length, 'outside', '', roots), blocks };
}

export function splitTests(text: string): TestParts {
  const starts = declaredTests(text).filter(entry => entry.depth === 0);
  const block = (start: number, end: number, name: string, occurrence: number): TestBlock => ({
    key: JSON.stringify([name, occurrence]), name, start, end,
    line: text.slice(0, start).split('\n').length, text: text.slice(start, end),
  });
  return { prefix: block(0, starts[0]?.start ?? text.length, '', 1),
    blocks: starts.map((entry, index) => block(entry.start, starts[index + 1]?.start ?? text.length, entry.name, entry.occurrence)) };
}
