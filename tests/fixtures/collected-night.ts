import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { locations } from '../../src/cli/paths.js';
import { loadConfig } from '../../src/config.js';
import { outcomes } from '../../src/cli/stored.js';
import { acquireInstanceLock, openDurable, ShiftLog } from '../../src/durable/index.js';
import { createTools, type Tools } from '../../src/pipeline/tools.js';
import { runShift, type RunShiftOptions } from '../../src/pipeline/shift.js';
import { Workspace } from '../../src/target/workspace.js';
import { withRepo, target, type Repo } from './repo.js';
import { changed, original, testText, joinedServices } from './joined-services.js';

async function seed(repo: Repo, names: string[]) {
  const manifest = '{"name":"collected-night-fixture","version":"1.0.0"}\n';
  const files: Record<string, string> = { 'package.json': manifest };
  for (const name of [...names, 'late']) {
    files[`src/${name}.mjs`] = original;
    files[`test/${name}.mjs`] = testText(name, false);
  }
  await repo.commit('fixture files', files);
  const commits = new Map<string, string>();
  for (const name of names) commits.set(name, await repo.commit(name,
    { [`src/${name}.mjs`]: changed, [`test/${name}.mjs`]: testText(name, true) }));
  return { manifest, commits };
}

async function createNight(repo: Repo, names: string[]) {
  const { manifest, commits } = await seed(repo, names);
  const localTarget = { ...target, cloneUrl: repo.hub.path, skipTitles: [...target.skipTitles, '^fixture files$'] };
  const config = { ...loadConfig({}, repo.root), targetRepoPath: join(repo.root, 'workspace'), shiftDurationHours: 0.25, workers: 2 };
  const paths = locations(repo.root, { TARGET_REPO_PATH: config.targetRepoPath });
  const workspace = await Workspace.open({ path: config.targetRepoPath, target: localTarget });
  const hash = createHash('sha256').update(JSON.stringify([manifest, 'none', '', '', localTarget.install, process.versions.node.split('.')[0]])).digest('hex');
  const deps = join(config.targetRepoPath, 'deps', hash);
  await mkdir(join(deps, 'node_modules'), { recursive: true });
  await writeFile(join(deps, '.ripcord-installed'), hash);
  let time = Date.now();
  const advance = (milliseconds: number): void => { time += milliseconds; };
  const hooks: { sleep?: () => Promise<void> } = {};
  const clock: Tools['clock'] = { now: () => new Date(time), sleep: async (milliseconds, signal) => {
    signal?.throwIfAborted();
    await hooks.sleep?.();
    advance(milliseconds);
  } };
  const standIns = joinedServices(advance);
  let lock = acquireInstanceLock(join(paths.state, 'instance.lock'));
  async function openTools() {
    const durable = await openDurable({ lock, file: join(paths.state, 'state.db'), clock: () => clock.now(), sleep: clock.sleep, outcomes });
    return createTools(config, localTarget, { durable, workspace, clock, ...standIns,
      stateRoot: paths.state, log: new ShiftLog(join(repo.root, 'runs', 'night-shift.log')) });
  }
  let tools = await openTools();
  async function close(): Promise<void> { await tools.lessons.close(); await tools.durable.close(); lock.release(); }
  return { repo, config, target: localTarget, paths, commits, advance, hooks, standIns,
    get tools() { return tools; },
    async reopen(): Promise<void> { await close(); lock = acquireInstanceLock(join(paths.state, 'instance.lock')); tools = await openTools(); },
    release(): void { lock.release(); },
    close,
    run(options: Partial<RunShiftOptions> = {}) {
      return runShift({ config, target: localTarget, tools, shiftId: 'collected', releaseLock: false, ...options });
    },
  };
}
export type CollectedNight = Awaited<ReturnType<typeof createNight>>;
export async function withCollectedNight(action: (night: CollectedNight) => Promise<void>, names = ['clean', 'retry']): Promise<void> {
  await withRepo(async repo => {
    const night = await createNight(repo, names);
    try { await action(night); }
    finally { await night.close(); }
  });
}
