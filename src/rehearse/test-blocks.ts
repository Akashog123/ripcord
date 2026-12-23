export interface TestBlock {
  key: string; name: string; line: number; text: string;
}
export interface TestParts { prefix: TestBlock; blocks: TestBlock[] }
export interface Declaration { name: string; parents: string[]; occurrence: number; start: number; depth: number; suite: boolean; computed?: boolean }

export function mask(text: string): string {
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
  if (title?.[2] === undefined || !/^\s*,/u.test(masked.slice(index + call[0].length + title[0].length))) return null;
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

export function testSpans(text: string): (Declaration & { line: number; endLine: number })[] {
  const masked = mask(text);
  return declaredTests(text).filter(test => !test.suite).map(test => ({ ...test,
    line: text.slice(0, test.start).split('\n').length,
    endLine: text.slice(0, callEnd(masked, test.start)).split('\n').length,
  }));
}

export function unreadableTestCalls(text: string): number[] {
  const masked = mask(text);
  const names = callNames(text);
  const lines: number[] = [];
  for (const match of masked.matchAll(/\b(\w+)(?:\.\w+)*\s*\(/gu)) {
    const testCall = names.get(match[1] ?? '') === false || /^\w+\.(?:test|it)\b/u.test(match[0]);
    if (testCall && !declaration(text, masked, match.index, names)) {
      lines.push(text.slice(0, match.index).split('\n').length);
    }
  }
  return lines;
}

export function splitTests(text: string): TestParts {
  const starts = declaredTests(text).filter(entry => entry.depth === 0);
  const block = (start: number, end: number, name: string, occurrence: number): TestBlock => ({
    key: JSON.stringify([name, occurrence]), name,
    line: text.slice(0, start).split('\n').length, text: text.slice(start, end),
  });
  return { prefix: block(0, starts[0]?.start ?? text.length, '', 1),
    blocks: starts.map((entry, index) => block(entry.start, starts[index + 1]?.start ?? text.length, entry.name, entry.occurrence)) };
}
