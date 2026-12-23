import { join } from 'node:path';
import { loadConfig } from '../config.js';
import { acquireInstanceLock, AlreadyRunningError } from '../durable/instance-lock.js';
import { createGitHub } from '../github/github.js';
import { payload } from '../pipeline/state.js';
import { advisoryHistory } from '../changes/advisory-history.js';
import { createRedactor } from '../redact.js';
import { compare, measureBaseline, recountedBaseline } from '../rehearse/baseline.js';
import { compareChecks, runChecks } from '../rehearse/checks.js';
import { runSuite } from '../rehearse/suite.js';
import { removedTests, unwrappedBaseline } from '../rehearse/witness.js';
import { createSonarClient } from '../sonar/client.js';
import { resolveSonarHost } from '../sonar/host.js';
import { loadTarget } from '../target/target.js';
import { Workspace } from '../target/workspace.js';
import { renderCard, type Card } from '../report/index.js';
import { requireCommit } from '../git/git.js';
import { storedCard } from './read.js';
import { openLedger, type Locations } from './stored.js';
import { CommandError, terminalText, type Terminal } from './terminal.js';
import { MergeDifference, undoCard, type UndoServices } from './undo.js';

async function servicesFor(paths: Locations, env: NodeJS.ProcessEnv, shift: string, card: Card, terminal: Terminal, warnings: string[]): Promise<{ branch: string; services: UndoServices }> {
  const config = loadConfig(env, paths.cwd);
  const target = loadTarget(paths.target);
  const workspace = await Workspace.open({ path: config.targetRepoPath, target, redact: createRedactor(config.secrets) });
  const hub = workspace.hub;
  const github = createGitHub({ fork: target.repo, hub, cwd: paths.cwd, env, redact: createRedactor(config.secrets) });
  const sonar = createSonarClient({ project: target.sonarProject, hostUrl: resolveSonarHost(config.sonarHostUrl, target.sonarHost),
    ...(config.sonarToken ? { token: config.sonarToken } : {}) });
  return { branch: target.baseBranch, services: {
    publishedAdvisories: () => github.securityAdvisories(target.advisoriesFrom ?? target.repo),
    advisoryHistory: () => { using ledger = openLedger(paths); return advisoryHistory(ledger, shift); },
    pull: number => github.pullRequest(number), gate: async (number, commit) => (await sonar.gate({ number, commit, signal: AbortSignal.timeout(30_000) })).status,
    main: async () => { const head = await github.baseHead(target.baseBranch); requireCommit(head); return head; },
    ready: (number, head) => github.readyPullRequest(number, head),
    merge: input => github.mergePullRequest(input), mergeCommit: number => github.mergeCommit(number),
    firstParent: async commit => {
      requireCommit(commit);
      await hub.git.run(['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
        'fetch', '--no-tags', '--refmap=', '--', `https://github.com/${target.repo}.git`, commit]);
      const parent = (await hub.git.run(['rev-parse', `${commit}^1`])).trim();
      requireCommit(parent); return parent;
    },
    testedMain: commit => {
      using ledger = openLedger(paths);
      const events = ledger.events(0, { item: `${shift}/${card.name}`, kind: 'undo-merged' });
      for (const event of events.reverse()) {
        const data = event.data;
        if (data && typeof data === 'object' && !Array.isArray(data) && data.commit === commit && data.final === card.final && typeof data.main === 'string') return Promise.resolve(data.main);
      }
      return Promise.resolve(null);
    },
    recordMerge: (commit, main) => {
      using ledger = openLedger(paths);
      ledger.appendEvent({ shift, item: `${shift}/${card.name}`, kind: 'undo-merged', level: 'INFO',
        message: 'Undo merge and tested main recorded.', data: { commit, main, final: card.final } });
      return Promise.resolve();
    },
    checkMerge: async (_card, main) => {
      using ledger = openLedger(paths);
      const item = ledger.items(shift).find(item => item.name === card.name);
      if (!item || !card.final) throw new Error('Stored merge inputs missing');
      const data = payload(item);
      await hub.git.run(['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
        'fetch', '--no-tags', '--refmap=', '--', `https://github.com/${target.repo}.git`, main]);
      const prepared = await workspace.prepare(main);
      const baseline = await measureBaseline({ hub, base: main, root: prepared.root, target, nodeModules: prepared.nodeModules });
      const folder = await hub.folder(main, { root: prepared.root, label: 'undo-merge' });
      try {
        await folder.git.run(['-c', 'user.name=Ripcord', '-c', 'user.email=ripcord@localhost', 'merge', '--no-commit', '--no-ff', card.final]);
        const packageChanges = await folder.git.run(['diff', '--cached', '--name-only', main, '--', 'package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc']);
        if (packageChanges.trim()) throw new Error('The rollback changes installed packages');
        const suite = await runSuite({ folder, target, baseline });
        const compared = await unwrappedBaseline({ hub, base: data.base, final: card.final, change: data.change, suite,
          baseline: recountedBaseline(suite, baseline, card.recounted ?? []) });
        const removed = await removedTests({ hub, base: data.base, final: card.final, change: data.change, baseline: compared });
        const checks = await runChecks({ folder, target, nodeModules: prepared.nodeModules, baselineChecks: baseline.checks });
        const comparison = compare(suite, compared, removed);
        if (comparison.unclear?.length) throw new Error(comparison.unclear.slice(0, 3).join('; '));
        const names = [...comparison.differences.map(entry => `${entry.file}: ${entry.test?.name ?? entry.kind}`),
          ...compareChecks(baseline.checks, checks).map(entry => entry.name)];
        if (names.length) throw new MergeDifference(names);
      } finally {
        try {
          const result = await hub.close(folder);
          if (!result.removed) warnings.push('Could not remove the merge folder; remove it when it is no longer in use.');
        } catch {
          warnings.push('Could not remove the merge folder; remove it when it is no longer in use.');
        }
      }
      for (const warning of warnings.splice(0)) terminal.write(warning);
    },
  } };
}
function mergeFailure(error: unknown, warnings: string[]): CommandError {
  const message = terminalText(error instanceof Error ? error.message : String(error));
  const reason = error instanceof CommandError ? error.message
    : `The merge could not be checked: ${message}; nothing was merged by this command. Inspect the target and try again.`;
  return new CommandError(`${reason}\n${warnings.join('\n')}`, error instanceof CommandError ? error.exitCode : 3);
}
export async function undoStored(paths: Locations, env: NodeJS.ProcessEnv, query: string, yes: boolean, terminal: Terminal): Promise<void> {
  const warnings: string[] = [];
  try {
    using lock = acquireInstanceLock(join(paths.state, 'instance.lock'));
    lock.assertHeld();
    const { facts, card } = await storedCard(paths, query, terminal);
    terminal.write(renderCard(card, facts));
    if (!['ready', 'brings_back'].includes(card.outcome)) throw new CommandError('Card outcome: refused; inspect npx ripcord show before trying to merge.', 3);
    const live = await servicesFor(paths, env, facts.shift, card, terminal, warnings);
    await undoCard(card, card.base || facts.base, live.branch, yes, live.services, terminal, facts.canary.result, { ...facts, pendingCards: facts.pendingCards ?? [] });
  } catch (error) {
    if (error instanceof AlreadyRunningError) throw new CommandError('The night is still running and holds the lock; wait for it to finish before running npx ripcord undo.', 3);
    if (warnings.length) throw mergeFailure(error, warnings);
    throw error;
  }
}
