import { allowedUrl, html, markdown } from './text.js';

export interface Prose { kind: 'prose'; value: string }
export interface Verbatim { kind: 'verbatim'; value: string }
interface Commit { kind: 'commit'; value: string }
interface Code { kind: 'code'; value: string }
interface Link { kind: 'link'; value: string; url: string }
type Part = Prose | Verbatim | Commit | Code | Link;
export function linked(label: Text, url: string): Text { return { parts: [{ kind: 'link', value: plainText(label), url }] }; }
export function inlineCode(value: string): Text { return { parts: [{ kind: 'code', value }] }; }
export interface Text { parts: readonly Part[] }
type Input = Text | Part | string | number;

function word(value: string): string { return value.toLowerCase().replace(/[.,;:!?]$/u, ''); }
export function prose(value: string): Prose {
  const text = value.replace(/[\p{Cc}\p{Cf}\p{Extended_Pictographic}]/gu, ' ')
    .replace(/[\u2013\u2014]/gu, ', ').replace(/!/gu, '.')
    .replace(/\b(?:proven|guaranteed|safe)\b/giu, '[omitted]').replace(/\s+/gu, ' ').replaceAll(' -- ', ', ').replaceAll(' - ', ', ').replaceAll(' ,', ',').trim();
  return { kind: 'prose', value: text.split(' ').filter((value, index, words) => index === 0 || word(value) !== word(words[index - 1] ?? '')).join(' ') };
}
export function verbatim(value: string): Verbatim { return { kind: 'verbatim', value }; }
export function commit(value: string): Text { return { parts: [{ kind: 'commit', value }] }; }
function parts(value: Input): readonly Part[] {
  if (typeof value === 'string' || typeof value === 'number') return [verbatim(String(value))];
  return 'parts' in value ? value.parts : [value];
}
// Unclassified input stays verbatim. Only explicitly model-authored prose can be rewritten.
export function line(strings: TemplateStringsArray, ...values: Input[]): Text {
  const result: Part[] = [];
  strings.forEach((text, index) => {
    result.push(verbatim(text));
    const value = values[index];
    if (value !== undefined) result.push(...parts(value));
  });
  return { parts: result };
}
export function joinText(values: readonly Text[], separator = '; '): Text {
  return { parts: values.flatMap((value, index) => index === 0 ? value.parts : [verbatim(separator), ...value.parts]) };
}
export function plainText(value: Text, full = false): string {
  return value.parts.map((part) => part.kind === 'commit' && !full ? part.value.slice(0, 10) : part.value).join('');
}
export function markdownText(value: Text, full = false, table = false): string {
  if (!value.parts.some((part) => part.kind === 'code' || part.kind === 'link')) return markdown(plainText(value, full), table);
  const pipe = table ? '\\|' : '|';
  return value.parts.map((part) => {
    if (part.kind === 'code') return '<code>' + html(part.value).replace(/\|/gu, pipe) + '</code>';
    const label = markdown(plainText({ parts: [part] }, full), table);
    const url = part.kind === 'link' ? allowedUrl(part.url) : null;
    return url === null ? label : `[${label}](<${url.replace(/>/gu, '%3E').replace(/</gu, '%3C')}>)`;
  }).join('');
}
export function htmlText(value: Text, full = false): string {
  return value.parts.map((part) => {
    if (part.kind === 'code') return '<code>' + html(part.value) + '</code>';
    if (part.kind === 'link') {
      const url = allowedUrl(part.url);
      return url === null ? html(part.value) : `<a href="${html(url)}">${html(part.value)}</a>`;
    }
    if (part.kind !== 'commit') return html(part.value);
    return `<span class="commit" title="${html(part.value)}">${html(full ? part.value : part.value.slice(0, 10))}</span>`;
  }).join('');
}
