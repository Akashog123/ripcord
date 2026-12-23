import { randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type { Redactor } from '../redact.js';
import { Unavailable } from '../durable/errors.js';
import { createGit, GitError, requireCommit, type Git, type GitAuthor } from './git.js';
import { pruneWorktrees, recoverHub } from './recover.js';
import { checkUrl, exists, finishClone, ownedRoot, prepareRoot, removeTemporary } from './hub-files.js';
import { recoverConfig, saveConfig } from './hub-config.js';
import { ignoredPaths } from './ignored.js';
import { addDisk, checkDiskLinks, checkNewLinks } from './snapshot-safety.js';
export { SnapshotRefused } from './snapshot-safety.js';

const networkTimeoutMs = 15 * 60 * 1000;

export interface Folder { readonly path: string; readonly commit: string; readonly git: Git }
interface HubOptions { path: string; origin: string; redact: Redactor }
interface CommitOptions { message: string; author: GitAuthor }
interface SnapshotOptions extends CommitOptions { parent: string }
interface Composition extends CommitOptions { base: string; take: readonly { from: string; paths: readonly string[] }[] }
export type CloseResult = { removed: true } | { removed: false; reason: string };
const folderPattern = /^[A-Za-z\d-]{1,40}-[a-f\d]{8}$/u;

function identity(author: GitAuthor): string[] {
  if (!author.name.trim() || !author.email.trim() || /[\r\n<>]/u.test(author.name + author.email)) throw new Error('Invalid author');
  return ['-c', `user.name=${author.name}`, '-c', `user.email=${author.email}`];
}

async function retryLock<T>(operation: () => Promise<T>): Promise<T> {
  const deadline = performance.now() + 10_000;
  for (;;) {
    try { return await operation(); }
    catch (error) {
      if (!(error instanceof GitError) || !/lock|already exists/iu.test(error.stderr) || performance.now() >= deadline) throw error;
      await delay(25);
    }
  }
}

function checkedPath(path: string): void {
  if (!path || isAbsolute(path) || path.split(/[\\/]/u).some(part => ['..', '.', '.git', ''].includes(part))) {
    throw new Error('Expected a relative repository path');
  }
}

export class Hub {
  readonly path: string;
  readonly git: Git;
  private readonly redact: Redactor;
  private pending: Promise<unknown> = Promise.resolve();
  private readonly configNotes = new Set<string>();

  private constructor(options: HubOptions) {
    this.path = resolve(options.path);
    this.redact = options.redact;
    this.git = createGit({ gitDir: this.path, redact: this.redact });
  }

  static async open(options: HubOptions): Promise<Hub> {
    checkUrl(options.origin);
    const hub = new Hub(options);
    await mkdir(dirname(hub.path), { recursive: true });
    if (!await exists(hub.path)) {
      await rm(`${hub.path}.config`, { force: true });
      await hub.clone(options.origin);
    }
    if (await exists(`${hub.path}.config`)) await hub.restoreConfig();
    if ((await hub.git.run(['rev-parse', '--is-bare-repository'])).trim() !== 'true') throw new Error('Hub must be bare');
    if ((await hub.git.run(['rev-parse', '--is-shallow-repository'])).trim() !== 'false') throw new Error('Shallow hubs are not supported');
    if ((await hub.git.run(['remote', 'get-url', 'origin'])).trim() !== options.origin) throw new Error(`Hub origin does not match at ${hub.path}. Delete this folder and start again.`);
    await saveConfig(hub.git, hub.path);
    return hub;
  }

  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.pending.then(operation);
    // A failed call must not poison the queue for later worktrees.
    this.pending = result.catch(() => undefined);
    return result;
  }

  private async clone(origin: string): Promise<void> {
    const temporary = `${this.path}-clone-${randomBytes(8).toString('hex')}`;
    try {
      await createGit({ gitDir: temporary, redact: this.redact }).run(['clone', '--bare', '--', origin, temporary], { timeoutMs: networkTimeoutMs });
      await finishClone(temporary, this.path);
    } catch (error) {
      if (error instanceof GitError && !error.aborted && (error.timedOut || /could not resolve|unable to access|connection|network|remote end hung up|requested URL returned error: 5\d\d/iu.test(error.stderr))) {
        throw new Unavailable(error.message);
      }
      throw error;
    } finally { await removeTemporary(temporary); }
  }

  private async restoreConfig(): Promise<void> {
    for (const note of await recoverConfig(this.path)) this.configNotes.add(note);
  }

  // At startup, hold the instance lock and end leftover processes before recovering the hub.
  async recover(): Promise<string[]> {
    return this.exclusive(async () => {
      const deleted = await recoverHub(this.path);
      await this.restoreConfig();
      const pruned = await pruneWorktrees(this.git, this.path);
      const notes = [...this.configNotes];
      this.configNotes.clear();
      return [...deleted, ...notes, ...pruned];
    });
  }

  async fetchTags(url: string): Promise<void> {
    checkUrl(url);
    await this.fetchRemote(['--no-tags', '--refmap=', '--', url, '+refs/tags/*:refs/tags/*'], 'Release tags', networkTimeoutMs);
  }

  async fetch(): Promise<void> {
    await this.fetchRemote(['origin', '+refs/heads/*:refs/remotes/origin/*'], 'Origin');
  }

  private async fetchRemote(args: string[], name: string, timeoutMs = 120_000): Promise<void> {
    try { await this.git.run(['fetch', '--prune', ...args], { timeoutMs }); }
    catch (error) {
      if (error instanceof GitError) throw new Unavailable(`${name} could not be fetched`);
      throw error;
    }
  }

  async folder(commit: string, options: { root: string; label: string }): Promise<Folder> {
    requireCommit(commit);
    if (!/^[A-Za-z\d-]{1,40}$/u.test(options.label)) throw new Error('Invalid folder label');
    const folder = await this.exclusive(async () => {
      await this.restoreConfig();
      const root = resolve(options.root);
      await prepareRoot(root);
      const path = join(root, `${options.label}-${randomBytes(4).toString('hex')}`);
      await retryLock(() => this.git.run(['worktree', 'add', '--no-checkout', '--detach', path, commit]));
      const dotGit = (await readFile(join(path, '.git'), 'utf8')).trim();
      const gitDir = resolve(path, dotGit.slice('gitdir: '.length));
      return { path, commit, git: createGit({ gitDir, workTree: path, redact: this.redact }) };
    });
    await folder.git.run(['reset', '--hard', commit]);
    return folder;
  }

  private async withIndex<T>(operation: (index: string) => Promise<T>): Promise<T> {
    const temporary = await mkdtemp(join(this.path, 'ripcord-index-'));
    try {
      await writeFile(join(temporary, '.ripcord-index'), 'Ripcord temporary index\n', { flag: 'wx' });
      return await operation(join(temporary, 'index'));
    }
    finally { await removeTemporary(temporary); }
  }

  async snapshot(folder: Folder, options: SnapshotOptions): Promise<{ commit: string; tree: string; changed: string[]; ignored: string[]; ignoredComplete: boolean }> {
    requireCommit(options.parent);
    const git = createGit({ gitDir: this.path, workTree: resolve(folder.path), redact: this.redact });
    await this.restoreConfig();
    await checkDiskLinks(this.git, options.parent, resolve(folder.path));
    return this.withIndex(async index => {
      await git.run(['read-tree', options.parent], { index });
      await addDisk(git, index);
      const ignored = await ignoredPaths(git, index);
      const tree = (await git.run(['write-tree'], { index })).trim();
      await checkNewLinks(this.git, options.parent, tree);
      const commit = await this.commit(tree, options.parent, options);
      const changed = (await this.git.run(['diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', options.parent, commit, '--'])).split('\0').filter(Boolean);
      return { commit, tree, changed, ...ignored };
    });
  }

  private async commit(tree: string, parent: string, options: CommitOptions): Promise<string> {
    return (await this.git.run([...identity(options.author), 'commit-tree', tree, '-p', parent], { input: options.message })).trim();
  }

  async compose(options: Composition): Promise<{ commit: string; tree: string; changed: string[] }> {
    requireCommit(options.base);
    for (const take of options.take) { requireCommit(take.from); take.paths.forEach(checkedPath); }
    return this.withIndex(async index => {
      await this.git.run(['read-tree', options.base], { index });
      const current = new Set((await this.git.run(['ls-files', '-z'], { index })).split('\0').filter(Boolean));
      for (const take of options.take) await this.takePaths(index, take, current);
      const tree = (await this.git.run(['write-tree'], { index })).trim();
      await checkNewLinks(this.git, options.base, tree);
      const commit = await this.commit(tree, options.base, options);
      const changed = (await this.git.run(['diff-tree', '--no-commit-id', '--name-only', '--no-renames', '-r', '-z', options.base, commit, '--'])).split('\0').filter(Boolean);
      return { commit, tree, changed };
    });
  }

  private async takePaths(index: string, take: Composition['take'][number], current: Set<string>): Promise<void> {
    for (const path of take.paths) {
      const remove = [...current].filter(name => name === path || name.startsWith(`${path}/`));
      for (const name of remove) current.delete(name);
      if (remove.length) await this.git.run(['update-index', '-z', '--index-info'], {
        index, input: remove.map(name => `0 ${'0'.repeat(take.from.length)}\t${name}\0`).join(''),
      });
      const source = await this.git.run(['--literal-pathspecs', 'ls-tree', '-r', '-z', take.from, '--', path]);
      if (source) await this.git.run(['update-index', '-z', '--index-info'], { index, input: source });
      for (const entry of source.split('\0').filter(Boolean)) current.add(entry.slice(entry.indexOf('\t') + 1));
    }
  }

  async keep(name: string, commit: string): Promise<void> {
    requireCommit(commit);
    const ref = this.ref(name);
    const previous = await this.kept(name);
    if (previous === commit) return;
    if (previous !== undefined) throw new Error('A different commit is already kept under that name');
    try { await this.git.run(['update-ref', ref, commit, '0'.repeat(commit.length)]); }
    catch (error) { if (await this.kept(name) !== commit) throw error; }
  }

  async kept(name: string): Promise<string | undefined> {
    const text = await this.git.run(['for-each-ref', '--format=%(objectname) %(refname)', this.ref(name)]);
    return text.split('\n').find(line => line.endsWith(` ${this.ref(name)}`))?.split(' ')[0];
  }

  private ref(name: string): string {
    if (!/^[A-Za-z\d-]{1,80}$/u.test(name)) throw new Error('Invalid keep name');
    return `refs/ripcord/${name}`;
  }

  private async unlock(path: string): Promise<void> {
    try { await this.git.run(['worktree', 'unlock', '--', path]); }
    catch (error) {
      if (!(error instanceof GitError) || !/is not locked|is not a working tree/iu.test(error.stderr)) throw error;
    }
  }

  async close(folder: Pick<Folder, 'path'>): Promise<CloseResult> {
    const path = resolve(folder.path);
    if (!folderPattern.test(basename(path))
      || !await ownedRoot(dirname(path))) throw new Error('Not a disposable folder');
    return this.exclusive(async () => {
      try {
        await this.unlock(path);
        await rm(path, { recursive: true, force: true });
        await retryLock(() => pruneWorktrees(this.git, this.path));
        return { removed: true };
      } catch (error) {
        if (!await exists(path)) return { removed: true };
        return { removed: false, reason: this.redact(error instanceof Error ? error.message : String(error)) };
      }
    });
  }

  async sweep(root: string): Promise<{ path: string; reason: string }[]> {
    const absolute = resolve(root);
    if (!await ownedRoot(absolute)) return [];
    const failed: { path: string; reason: string }[] = [];
    for (const entry of await readdir(absolute, { withFileTypes: true })) {
      if (!folderPattern.test(entry.name)) continue;
      const path = join(absolute, entry.name);
      const result = await this.close({ path });
      if (!result.removed) failed.push({ path, reason: result.reason });
    }
    return failed;
  }
}
