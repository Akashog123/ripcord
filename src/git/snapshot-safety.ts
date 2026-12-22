import { lstat, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { GitError, type Git } from './git.js';

export class SnapshotRefused extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotRefused'; }
}

export async function checkConfig(git: Git, checkout = false): Promise<void> {
  const keys = await git.run(['config', '--local', '--no-includes', '--name-only', '--list']);
  const dangerous = /^(?:filter\.|include\.|includeif\.|core\.(?:hookspath|fsmonitor|sshcommand)$|extensions\.worktreeconfig$|diff\..*\.command$)/iu;
  if (keys.split('\n').some(key => dangerous.test(key))) {
    if (checkout) throw new Error('The hub was changed and must be made again.');
    throw new SnapshotRefused('Snapshot refused because the shared Git configuration can run external programs.');
  }
}

export async function checkDiskLinks(git: Git, parent: string, root: string, prefix = ''): Promise<void> {
  if ((await lstat(root)).isSymbolicLink()) throw new SnapshotRefused('New symlinks and submodules are not allowed in a snapshot.');
  for (const entry of await readdir(root)) {
    if (entry === '.git') continue;
    const path = join(root, entry);
    const relative = prefix + entry;
    const stat = await lstat(path);
    if (stat.isSymbolicLink()) {
      if (process.platform === 'win32' || stat.isDirectory()) throw new SnapshotRefused('Links on disk are not allowed in a snapshot.');
      const previous = await git.run(['--literal-pathspecs', 'ls-tree', '-z', parent, '--', relative]);
      if (!previous.startsWith('120000 ')) throw new SnapshotRefused('New symlinks and submodules are not allowed in a snapshot.');
    } else if (stat.isDirectory()) {
      await checkDiskLinks(git, parent, path, relative + '/');
    }
  }
}

export async function addDisk(git: Git, index: string): Promise<void> {
  try { await git.run(['add', '--all', '--', '.'], { index }); }
  catch (error) {
    const files = /invalid path|does not have a commit checked out|Filename too long|is outside repository|unable to index file|unable to stat|beyond a symbolic link/iu;
    const infrastructure = /No space left on device|Permission denied|unable to write|index\.lock/iu;
    if (error instanceof GitError && !error.timedOut && !error.aborted && error.exitCode !== null && error.exitCode > 0
      && files.test(error.stderr) && !infrastructure.test(error.stderr)) {
      throw new SnapshotRefused('Snapshot refused because Git could not add the files on disk.');
    }
    throw error;
  }
}

export async function checkNewLinks(git: Git, parent: string, tree: string): Promise<void> {
  const changes = (await git.run(['diff-tree', '-r', '-z', '--raw', '--no-renames', parent, tree, '--'])).split('\0');
  for (let index = 0; index < changes.length - 1; index += 2) {
    const [before, after] = (changes[index] ?? '').split(' ');
    if ((after === '120000' || after === '160000') && before !== ':' + after) {
      throw new SnapshotRefused('New symlinks and submodules are not allowed in a snapshot.');
    }
  }
}
