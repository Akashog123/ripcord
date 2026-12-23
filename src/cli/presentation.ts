import { countText } from '../durable/count.js';

export function outcomeCount(name: string, count: number): string {
  const words = outcomeNames[name];
  return countText(count, words?.singular ?? 'not checked', words?.plural ?? 'not checked');
}
export function localTime(value: string | number | Date): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}` : 'not recorded';
}
export function localDate(value: string | Date): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` : 'not recorded';
}
export function duration(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return `${String(seconds)} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes >= 60) return `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`;
  const remainder = seconds % 60 ? ' ' + String(seconds % 60) + ' s' : '';
  return `${String(minutes)} min${remainder}`;
}
export function wrap(text: string, width = 88, indent = ''): string[] {
  const lines: string[] = [];
  let line = indent;
  for (const token of text.split(/\s+/u)) {
    let word = token;
    if (line.length > indent.length && line.length + word.length + 1 > width) { lines.push(line); line = indent; }
    while (word.length > width - indent.length) {
      lines.push(indent + word.slice(0, width - indent.length));
      word = word.slice(width - indent.length);
    }
    line += `${line.length > indent.length ? ' ' : ''}${word}`;
  }
  if (line.trim()) lines.push(line);
  return lines;
}
export const outcomeNames: Readonly<Record<string, { singular: string; plural: string }>> = {
  ready: { singular: 'ready', plural: 'ready' },
  unwitnessed: { singular: 'without a test that notices', plural: 'without a test that notices' },
  tangled: { singular: 'needs other undos first', plural: 'need other undos first' },
  brings_back: { singular: 'would bring back a known flaw', plural: 'would bring back known flaws' },
  gave_up: { singular: 'given up', plural: 'given up' },
  not_checked: { singular: 'not checked', plural: 'not checked' },
};
export const stepNames: Readonly<Record<string, string>> = {
  baseline: 'checking the original suite', poll: 'looking for new changes', rank: 'choosing the next changes',
  fetch: 'fetching the base', list: 'listing changes', enqueue: 'saving the list of changes',
  commit: 'preparing the canary', close: 'closing the canary pull request', headline: 'writing the final report',
  witness: "testing Git's own rollback", revert: 'Git prepares the undo', test: 'checking which tests notice the undo', plan: 'planning the rollback', rewrite: 'writing the rollback', tests: 'taking back the test edits',
  trace: 'checking that the original change is removed', suite: 'the full suite runs', checks: 'the target checks run', inspect: 'the independent inspector reads the rollback',
  sonar: 'waiting for SonarQube', gate: 'checking the SonarQube gate', publish: 'publishing the pull request', pull: 'updating the pull request', facts: 'saving the result',
};
