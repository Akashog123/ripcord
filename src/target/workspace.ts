import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Hub } from '../git/hub.js';
import { requireCommit } from '../git/git.js';
import { npmCommand } from '../process/npm.js';
import { baseEnv, runProcess } from '../process/run-process.js';
import { createRedactor, type Redactor } from '../redact.js';
import type { Target } from './target.js';
import { Unavailable } from '../durable/errors.js';
import { finishClone } from './finish-clone.js';

interface WorkspaceOptions { path: string; target: Target; redact?: Redactor }
export interface Prepared { hash: string; root: string; nodeModules: string }
interface InstallInput { manifest: string; lockName: string; lock: string; npmrc: string }
export interface SweepFailure { path: string; reason: string }

async function entries(path: string): Promise<import('node:fs').Dirent[]> {
  try { return await readdir(path, { withFileTypes: true }); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return [];
    throw error;
  }
}

async function ready(root: string, hash: string): Promise<boolean> {
  try { return await readFile(join(root, '.ripcord-installed'), 'utf8') === hash; }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

export function cleanNpmrc(text: string): string {
  return text.split(/\r?\n/u).filter(line => !/token|password|_auth/iu.test(line)).join('\n');
}

export class Workspace {
  readonly hub: Hub;
  private readonly options: WorkspaceOptions;
  private readonly pending = new Map<string, Promise<Prepared>>();
  private constructor(hub: Hub, options: WorkspaceOptions) { this.hub = hub; this.options = options; }

  static async open(options: WorkspaceOptions): Promise<Workspace> {
    const hub = await Hub.open({ path: join(resolve(options.path), 'hub.git'), origin: options.target.cloneUrl,
      redact: options.redact ?? createRedactor([]) });
    return new Workspace(hub, options);
  }

  async prepare(baseCommit: string): Promise<Prepared> {
    requireCommit(baseCommit);
    const manifest = await this.hub.git.run(['show', `${baseCommit}:package.json`]);
    const names = (await this.hub.git.run(['ls-tree', '-z', '--name-only', baseCommit])).split('\0');
    const lockName = ['npm-shrinkwrap.json', 'package-lock.json'].find(name => names.includes(name)) ?? 'none';
    const lock = lockName === 'none' ? '' : await this.hub.git.run(['show', `${baseCommit}:${lockName}`]);
    const npmrc = names.includes('.npmrc') ? cleanNpmrc(await this.hub.git.run(['show', `${baseCommit}:.npmrc`])) : '';
    const input = { manifest, lockName, lock, npmrc };
    const hash = createHash('sha256').update(JSON.stringify([manifest, lockName, lock, npmrc,
      this.options.target.install, process.versions.node.split('.')[0]])).digest('hex');
    const existing = this.pending.get(hash);
    if (existing) return existing;
    const operation = this.install(hash, input);
    this.pending.set(hash, operation);
    try { return await operation; }
    finally { this.pending.delete(hash); }
  }

  private async install(hash: string, input: InstallInput): Promise<Prepared> {
    const deps = join(resolve(this.options.path), 'deps');
    const destination = join(deps, hash);
    await mkdir(deps, { recursive: true });
    if (!await ready(destination, hash)) await this.installTemporary(deps, destination, hash, input);
    const root = join(destination, 'wt');
    await mkdir(root, { recursive: true });
    return { hash, root, nodeModules: join(destination, 'node_modules') };
  }

  private async installTemporary(deps: string, destination: string, hash: string, input: InstallInput): Promise<void> {
    const temporary = await mkdtemp(join(deps, 'install-'));
    try {
      await writeFile(join(temporary, 'package.json'), input.manifest);
      if (input.lockName !== 'none') await writeFile(join(temporary, input.lockName), input.lock);
      await writeFile(join(temporary, '.npmrc'), input.npmrc);
      const command = npmCommand([...this.options.target.install, '--ignore-scripts']);
      const result = await runProcess({ ...command, cwd: temporary, env: baseEnv(process.env), timeoutMs: 600_000,
        redact: this.options.redact ?? createRedactor([]) });
      if (result.exitCode !== 0 || result.timedOut || result.aborted || result.spawnError || result.lingering) {
        if (result.timedOut || /ENOTFOUND|EAI_AGAIN|ECONN|ETIMEDOUT|network|fetch failed|(?:HTTP|status(?:Code)?)[ :]+(?:429|5\d\d)|E(?:429|5\d\d)/iu.test(result.stderr + result.stdout)) {
          throw new Unavailable('Dependency packages could not be downloaded');
        }
        throw new Error(`Dependency install did not complete: ${result.stderr}`);
      }
      await writeFile(join(temporary, '.ripcord-installed'), hash);
      try { await finishClone(temporary, destination); }
      catch (error) { if (!await ready(destination, hash)) throw error; }
    } finally { await rm(temporary, { recursive: true, force: true }); }
  }

  async sweep(): Promise<SweepFailure[]> {
    const root = resolve(this.options.path);
    const failures: SweepFailure[] = [];
    for (const name of ['trace', 'test-plans']) failures.push(...await this.hub.sweep(join(root, name)));
    for (const entry of await entries(join(root, 'deps'))) {
      const path = join(root, 'deps', entry.name);
      if (/^install-/u.test(entry.name)) {
        try { await rm(path, { recursive: true, force: true }); }
        catch (error) { failures.push({ path, reason: (this.options.redact ?? createRedactor([]))(String(error)) }); }
      } else if (entry.isDirectory() && /^[a-f\d]{64}$/u.test(entry.name)) {
        failures.push(...await this.hub.sweep(join(path, 'wt')));
      }
    }
    return failures;
  }
}
