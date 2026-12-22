import { createHash } from 'node:crypto';
import { requireCommit } from '../git/git.js';

export function evidenceName(shift: string, name: string, file: string): string {
  const id = createHash('sha256').update(shift).digest('hex').slice(0, 16);
  return `s-${id}/${name}/${file}.json`;
}

export function closingEpoch(outcome: string): string { return `close-${outcome}`; }

export const commitAuthor = { name: 'Ripcord', email: 'ripcord@ripcord.invalid' } as const;

export function changeName(commit: string): string {
  requireCommit(commit);
  return `c-${commit.slice(0, 10)}`;
}

export function itemKey(shift: string, commit: string): string {
  if (!shift) throw new Error('Shift id must not be empty');
  return `${shift}/${changeName(commit)}`;
}

export function keptName(shift: string, commit: string, kind: 'git-undo' | 'candidate' | 'final' | 'test-edit', attempt?: number): string {
  if (!shift) throw new Error('Shift id must not be empty');
  const suffix = createHash('sha256').update(shift).digest('hex').slice(0, 8);
  const name = `${changeName(commit)}-${suffix}-${kind}`;
  if (kind === 'git-undo') return name;
  if (attempt === undefined || !Number.isSafeInteger(attempt) || attempt < 1) throw new RangeError('Invalid attempt');
  return `${name}-${String(attempt)}`;
}

export function branchName(commit: string): string {
  return `ripcord/undo-${changeName(commit).slice(2)}`;
}
