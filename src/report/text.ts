import { sonarCloudHosts } from '../sonar/host.js';

export function visibleControls(value: string, terminal: boolean | 'markdown' = false): string {
  let pattern = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
  if (terminal === true) pattern = /[\p{Cc}\p{Cf}]/gu;
  if (terminal === 'markdown') pattern = /[\p{Cc}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu;
  return value.replace(pattern, (character) => {
    if (character === '\t') return character;
    if (character === '\n') return '\\n';
    if (character === '\r') return '\\r';
    return '\\u' + (character.codePointAt(0) ?? 0).toString(16).padStart(4, '0');
  });
}
export function html(value: string): string {
  return visibleControls(value, 'markdown').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;').replace(/'/gu, '&#39;')
    .replace(/[\p{Cc}\p{Cf}]/gu, (character) => `&#${String(character.codePointAt(0) ?? 0)};`);
}
function markdownUnderscores(value: string): string {
  return value.replace(/_+/gu, (run, offset: number) => {
    const word = /[\p{L}\p{N}_]/u;
    const inside = word.test(value[offset - 1] ?? '') && word.test(value[offset + run.length] ?? '');
    return inside ? run : run.replace(/_/gu, '\\_');
  });
}
function markdownLiteral(value: string, table: boolean, start: boolean): string {
  let escaped = value.replace(/\\(?=[!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/gu, '\\\\')
    .replace(/&(?=(?:#\d+|#x[\da-f]+|[a-z][a-z\d]+);)/giu, '&amp;')
    .replace(/[`*\[\]<~]/gu, '\\$&');
  escaped = markdownUnderscores(escaped);
  if (start) escaped = escaped.replace(/^( {0,3})(#{1,6})(?=\s|$)/u, '$1\\$2')
    .replace(/^( {0,3})(>)/u, '$1\\$2')
    .replace(/^( {0,3})([+\-])(?=\s|$)/u, '$1\\$2')
    .replace(/^( {0,3}\d{1,9})([.)])(?=\s|$)/u, '$1\\$2')
    .replace(/^( {0,3})(-{3,})$/u, '$1\\$2');
  return table ? escaped.replace(/\|/gu, '\\|') : escaped;
}
export function markdown(value: string, table = false): string {
  const text = visibleControls(value, 'markdown');
  const addresses = /(?:https?:\/\/|ftp:\/\/|www\.)[^\s<>`]+|\b[\w.+-]{1,64}@[a-z\d.-]{1,253}\.[a-z]{2,63}\b/giu;
  const result: string[] = [];
  let end = 0;
  for (const match of text.matchAll(addresses)) {
    const prefix = markdownLiteral(text.slice(end, match.index), table, end === 0);
    const protectBacktick = !text.includes('`') && !(table && match[0].includes('|')) && prefix.endsWith('\\');
    result.push(prefix + (protectBacktick ? '\\' : ''));
    const address = match[0];
    if (text.includes('`') || (table && address.includes('|'))) {
      result.push(markdownLiteral(address, table, false).replace(/[.:/@]/gu, (character) => `&#${String(character.codePointAt(0) ?? 0)};`));
    } else result.push('`' + address + '`');
    end = match.index + address.length;
  }
  result.push(markdownLiteral(text.slice(end), table, end === 0));
  return result.join('');
}
export function allowedUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !(url.hostname === 'github.com' || sonarCloudHosts.some(host => host === url.origin))) return null;
    if (url.username || url.password || url.port || /[\p{Cc}\p{Cf}]/u.test(value)) return null;
    return url.href;
  } catch {
    return null;
  }
}
export function plural(count: number, word: string): string {
  return `${String(count)} ${word}${count === 1 ? '' : 's'}`;
}
export function duration(minutes: number | null): string {
  if (minutes === null) return 'unknown';
  const seconds = Math.round(minutes * 60);
  if (seconds > 0 && seconds < 60) return `${String(seconds)} s`;
  const rounded = Math.round(minutes);
  const hours = Math.floor(rounded / 60);
  if (hours === 0) return `${String(rounded)} min`;
  return `${String(hours)} h${rounded % 60 === 0 ? '' : ' ' + String(rounded % 60) + ' min'}`;
}
export function utc(value: string | null): string {
  if (value === null) return 'unknown';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? 'unknown' : `${date.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}
export interface Pricing { unknownCalls: number; estimated: boolean }
const defaultPricing = Object.freeze({ unknownCalls: 0, estimated: false });
export function money(micros: number, pricing: Pricing = defaultPricing): string {
  const amount = `$${(micros / 1_000_000).toFixed(2)}`;
  const estimate = pricing.estimated ? 'estimated ' : '';
  if (pricing.unknownCalls === 0) return estimate + amount;
  return `at least ${estimate}${amount} (${plural(pricing.unknownCalls, 'call')} without a price)`;
}
