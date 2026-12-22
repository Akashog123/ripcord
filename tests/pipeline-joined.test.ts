import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { acquireInstanceLock, openDurable, ShiftLog } from '../src/durable/index.js';
import { createTools, type Tools, type ItemFacts } from '../src/pipeline/tools.js';
import { evidenceName } from '../src/pipeline/names.js';
import { runShift } from '../src/pipeline/shift.js';
import { Workspace } from '../src/target/workspace.js';
import { target, withRepo } from './fixtures/repo.js';
import { original, changed, conflictOriginal, conflictChanged, conflictLater, testText, joinedServices } from './fixtures/joined-services.js';

it('joins runShift, real steps, repository checks and the closed ledger', async () => {
  await withRepo(async repo => {
    const manifest = '{"name":"joined-fixture","version":"1.0.0"}\n';
    await repo.commit('fixture files', { 'package.json': manifest,
      'src/clean.mjs': original, 'src/conflict.mjs': conflictOriginal, 'src/retry.mjs': original,
      'test/clean.mjs': testText('clean', false), 'test/conflict.mjs': testText('conflict', false), 'test/retry.mjs': testText('retry', false) });
    const commits: string[] = [];
    for (const name of ['clean', 'conflict', 'retry']) {
      commits.push(await repo.commit(name, { [`src/${name}.mjs`]: name === 'conflict' ? conflictChanged : changed,
        [`test/${name}.mjs`]: testText(name, true) }));
    }
    await repo.commit('independent later edit', { 'src/conflict.mjs': conflictLater });
    const localTarget = { ...target, cloneUrl: repo.hub.path, skipTitles: [...target.skipTitles, '^fixture files$'] };
    const workspace = await Workspace.open({ path: join(repo.root, 'workspace'), target: localTarget });
    const hash = createHash('sha256').update(JSON.stringify([manifest, 'none', '', '', localTarget.install, process.versions.node.split('.')[0]])).digest('hex');
    const deps = join(repo.root, 'workspace', 'deps', hash);
    await mkdir(join(deps, 'node_modules'), { recursive: true });
    await writeFile(join(deps, '.ripcord-installed'), hash);
    const lock = acquireInstanceLock(join(repo.root, 'lock.db'));
    let time = Date.now();
    const clock: Tools['clock'] = { now: () => new Date(time), sleep: (ms, signal) => {
      signal?.throwIfAborted();
      time += ms;
      return Promise.resolve();
    } };
    const durable = await openDurable({ lock, file: join(repo.root, 'state.db'), clock: () => clock.now(), sleep: clock.sleep,
      outcomes: ['ready', 'not_checked', 'gave_up', 'unwitnessed', 'tangled', 'brings_back'] });
    const standIns = joinedServices();
    const config = { ...loadConfig({}, repo.root), targetRepoPath: join(repo.root, 'workspace'), shiftDurationHours: 0.25, workers: 1 };
    const tools = await createTools(config, localTarget, { durable, workspace, clock, ...standIns,
      stateRoot: join(repo.root, 'state'), log: new ShiftLog(join(repo.root, 'shift.log')) });
    try {
      const result = await runShift({ config, target: localTarget, tools, shiftId: 'joined' });
      expect(result.stopped).toBe('time');
      expect(clock.now().toISOString()).toBe(result.shift.plannedEnd);
      expect(result.idleMs).toBe(config.shiftDurationHours * 3_600_000);
      expect(result.canary).toBe('rejected');
      expect(result.shift.ended).not.toBeNull();
      expect(result.items).toHaveLength(3);
      expect(result.items.every(item => item.closed !== null && item.outcome === 'ready')).toBe(true);
      const facts: ItemFacts[] = [];
      for (const item of result.items) {
        facts.push(JSON.parse(await readFile(join(repo.root, 'state', 'evidence', evidenceName('joined', item.name, 'facts')), 'utf8')) as ItemFacts);
      }
      expect(facts.find(fact => fact.change.commit === commits[0])?.undo?.state).toBe('clean');
      expect(facts.find(fact => fact.change.commit === commits[1])?.undo?.state).toBe('conflict');
      expect(facts.find(fact => fact.change.commit === commits[2])?.attempts.map(attempt => attempt.result)).toEqual(['failed', 'passed']);
      expect(standIns.calls.get('src/retry.mjs')).toBe(2);
      expect(standIns.tasks.some(task => task.includes('Lines of the change remain') && task.includes('src/retry.mjs'))).toBe(true);
      expect(durable.ledger.items('joined').filter(item => item.name.startsWith('c-')).every(item => item.outcome === 'ready')).toBe(true);
    } finally { await tools.lessons.close(); await durable.close(); lock.release(); }
  });
}, 240_000);
