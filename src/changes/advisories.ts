import type { Hub } from '../git/hub.js';
import type { FileRoles } from '../target/target.js';

export function flawText(flaw: string, from?: 'message' | 'code' | 'crew' | 'date' | null): string {
  if (from === 'crew') return `${flaw} (the commit does not say so; our crew matched it with the advisory)`;
  if (from === 'date') return `${flaw} (it reached main without a pull request, shortly before they were published)`;
  return flaw === 'Merge commit from fork'
    ? 'the one this security fix closed (GitHub merged it from a private advisory fork)' : flaw;
}

export function flawSentence(from?: 'message' | 'code' | 'crew' | 'date' | null): string {
  if (from === 'crew') return 'Do not undo: this change fixed a published flaw.';
  if (from === 'date') return 'Do not undo: this looks like a security fix.';
  return 'Do not undo: a known flaw comes back.';
}

interface AdvisoryOptions {
  hub: Hub; parent: string; commit: string; message: string; files: FileRoles; patterns: readonly string[]; merge?: boolean;
}
interface Advisory { flaw: string | null; flawFrom: 'message' | 'code' | null }

function advisoryIds(text: string, patterns: readonly string[]): string[] {
  const matches = patterns.flatMap(pattern => [...text.matchAll(new RegExp(pattern, 'giu'))].map(match => match[0]));
  return [...new Set(matches.filter(value => /^[\p{L}\p{N}_][\p{L}\p{N}_.:/-]*$/u.test(value)))];
}

export function changedLines(patch: string): { added: string; removed: string } {
  const added: string[] = [];
  const removed: string[] = [];
  let hunk = false;
  for (const line of patch.split('\n')) {
    if (line.startsWith('diff --git ')) hunk = false;
    else if (line.startsWith('@@ ')) hunk = true;
    else if (hunk && line.startsWith('+')) added.push(line.slice(1));
    else if (hunk && line.startsWith('-')) removed.push(line.slice(1));
  }
  return { added: added.join('\n'), removed: removed.join('\n') };
}

async function inParent(hub: Hub, parent: string, id: string, patterns: readonly string[]): Promise<boolean> {
  const text = await hub.git.run(['grep', '--no-textconv', '--no-color', '--no-line-number', '-h',
    '-i', '-F', '-e', id, parent, '--'], { allowExitCodes: [1] });
  return advisoryIds(text, patterns).some(match => match.toLowerCase() === id.toLowerCase());
}

export async function readAdvisory(options: AdvisoryOptions): Promise<Advisory> {
  const { hub, parent, commit, message, files, patterns } = options;
  const messages = options.merge ? await hub.git.run(['log', '--format=%B', `${parent}..${commit}`, '--']) : message;
  const fromMessage = patterns.map(pattern => new RegExp(pattern, 'iu').exec(messages)?.[0]).find(Boolean);
  if (fromMessage) return { flaw: fromMessage, flawFrom: 'message' };
  const paths = [...files.source, ...files.tests];
  if (!paths.length) return { flaw: null, flawFrom: null };
  const patch = await hub.git.run(['--literal-pathspecs', 'diff', '--no-ext-diff', '--no-textconv', '--no-color',
    '--no-renames', '--unified=0', parent, commit, '--', ...paths]);
  const { added, removed } = changedLines(patch);
  const removedIds = new Set(advisoryIds(removed, patterns).map(id => id.toLowerCase()));
  for (const id of advisoryIds(added, patterns)) {
    if (!removedIds.has(id.toLowerCase()) && !await inParent(hub, parent, id, patterns)) return { flaw: id, flawFrom: 'code' };
  }
  return { flaw: null, flawFrom: null };
}
