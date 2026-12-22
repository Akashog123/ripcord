import type { Git } from '../src/git/git.js';

function quotedPath(path: string): string {
  const bytes = Array.from(Buffer.from(path), byte => {
    if (byte >= 32 && byte < 127 && byte !== 34 && byte !== 92) return String.fromCharCode(byte);
    return '\\' + byte.toString(8).padStart(3, '0');
  });
  return '"' + bytes.join('') + '"';
}

function treeEntry(record: string): { hash: string; path: string } {
  const tab = record.indexOf('\t');
  const [, type, hash] = record.slice(0, tab).split(' ');
  if (tab < 0 || type !== 'blob' || !hash) throw new Error('Checkout fixture must contain only files.');
  return { hash, path: record.slice(tab + 1) };
}

export async function verifyCheckout(git: Git, parent: string): Promise<void> {
  const tree = await git.run(['ls-tree', '-r', '-z', '--full-tree', parent, '--']);
  const entries = tree.split('\0').filter(Boolean).map(treeEntry);
  if (entries.length === 0) return;
  // Read raw disk bytes in one native batch, without stat-cache flags or content filters.
  const hashes = await git.run(['hash-object', '--no-filters', '--stdin-paths'], {
    input: entries.map(entry => quotedPath(entry.path)).join('\n') + '\n',
  });
  const expected = entries.map(entry => entry.hash).join('\n') + '\n';
  if (hashes !== expected) throw new Error('Checkout contents differ from the expected commit.');
}
