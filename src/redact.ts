export type Redactor = (text: string) => string;
const replacement = '[redacted]';

function escapePattern(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function encodedPattern(value: string): string {
  return escapePattern(value).replaceAll(/%[\dA-F]{2}/gu, part =>
    part.replaceAll(/[A-F]/gu, letter => `[${letter}${letter.toLowerCase()}]`));
}

function secretPatterns(values: readonly string[]): RegExp[] {
  const patterns = new Set<string>();
  for (const value of values) {
    patterns.add(escapePattern(value));
    patterns.add(encodedPattern(encodeURIComponent(value.toWellFormed())));
    patterns.add(encodedPattern(new URLSearchParams({ v: value }).toString().slice(2)));
    patterns.add(escapePattern(JSON.stringify(value).slice(1, -1)));
  }
  // Lookaheads also find overlapping occurrences of the same known value.
  return [...patterns].map(pattern => new RegExp(`(?=(${pattern}))`, 'gu'));
}

interface Range { start: number; end: number }

function basicRanges(text: string, values: ReadonlySet<string>): Range[] {
  const ranges: Range[] = [];
  for (const match of text.matchAll(/Basic[ \t]+([a-z\d+/]+=*)/giu)) {
    const decoded = Buffer.from(match[1] ?? '', 'base64').toString('utf8');
    const colon = decoded.indexOf(':');
    if (colon >= 0 && (values.has(decoded.slice(0, colon)) || values.has(decoded.slice(colon + 1)))) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return ranges;
}

function replaceRanges(text: string, ranges: Range[]): string {
  ranges.sort((a, b) => a.start - b.start || b.end - a.end);
  const parts: string[] = [];
  let end = 0;
  let active = false;
  for (const range of ranges) {
    if (!active || range.start > end) {
      parts.push(text.slice(end, range.start), replacement);
      active = true;
    }
    end = Math.max(end, range.end);
  }
  parts.push(text.slice(end));
  return parts.join('');
}

export function createRedactor(secrets: readonly string[]): Redactor {
  const values = new Set(secrets.flatMap(secret => [secret, ...secret.split(/\r?\n/u)]).filter(secret => secret.length >= 6));
  const patterns = [
    ...secretPatterns([...values]),
    /Bearer[ \t]+[a-z\d._~+/-]+=*/giu,
    /sk-[A-Za-z\d_-]{16,}/gu,
    /(?:sqp_|squ_|sqa_|ghp_|gho_|github_pat_)[A-Za-z\d_-]+/gu,
    /(?<=:\/\/)[^\s/@:]*:[^\s/@]*(?=@)/gu,
  ];
  return text => {
    const ranges = basicRanges(text, values);
    for (const pattern of patterns) {
      for (const match of text.matchAll(pattern)) {
        ranges.push({ start: match.index, end: match.index + (match[1] ?? match[0]).length });
      }
    }
    return replaceRanges(text, ranges);
  };
}
