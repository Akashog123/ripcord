import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Tools } from '../../src/pipeline/tools.js';
import { oldTest } from './repo.js';

export const original = 'export const value = 1;\nexport const extra = 1;\n';
export const changed = 'export const value = 2;\nexport const extra = 2;\n';
export const conflictOriginal = 'export const value = 1; export const later = 0;\n';
export const conflictChanged = 'export const value = 2; export const later = 0;\n';
export const conflictLater = 'export const value = 2; export const later = 1;\n';
const conflictUndo = 'export const value = 1; export const later = 1;\n';
export function testText(name: string, feature: boolean): string {
  return `import { value } from '../src/${name}.mjs';\n${oldTest}${feature ? "test('feature', () => assert.equal(value, 2));\n" : ''}`;
}

export function joinedServices(tick: (milliseconds: number) => void = () => undefined) {
  const pulls = new Map<number, Awaited<ReturnType<Tools['github']['ensurePullRequest']>>>();
  const heads = new Map<string, string>();
  const closed = new Set<number>();
  const calls = new Map<string, number>();
  const tasks: string[] = [];
  const github: Tools['github'] = {
    securityAdvisories: () => Promise.resolve([]),
    branchHead: branch => Promise.resolve(heads.get(branch) ?? ''),
    pushBranch: input => { heads.set(input.branch, input.commit); return Promise.resolve(); },
    ensurePullRequest: input => {
      const previous = [...pulls.values()].find(pull => pull.headRefName === input.branch);
      const number = previous?.number ?? pulls.size + 1;
      const pull = { number, state: 'OPEN' as const, headRefOid: input.head, headRefName: input.branch,
        baseRefName: input.base, isDraft: input.draft, isCrossRepository: false,
        url: `https://github.com/test/repository/pull/${String(number)}` };
      pulls.set(number, pull);
      return Promise.resolve(pull);
    },
    reopenPullRequest: (number, head) => {
      const pull = pulls.get(number);
      if (pull?.headRefOid !== head) return Promise.reject(new Error('Pull request head does not match'));
      closed.delete(number);
      return Promise.resolve(pull);
    },
    reanalyse: (number, head) => github.reopenPullRequest(number, head),
    openPullRequests: () => Promise.resolve([...pulls.values()].filter(pull => !closed.has(pull.number))),
    closePullRequest: number => { closed.add(number); return Promise.resolve('CLOSED'); },
    mergePullRequest: () => Promise.reject(new Error('Never merge overnight')),
  };
  const crew: Tools['crew'] = {
    matchAdvisory: () => Promise.resolve({ matches: [], unchecked: [] }),
    spent: () => ({ microDollars: 0, unknownCalls: 0 }), spentMicros: () => 0,
    rankChanges: inputs => Promise.resolve({ order: inputs.map(input => ({ name: input.name, why: 'fixture' })), source: 'crew', repaired: [] }),
    planUndo: input => {
      tick(1000);
      return Promise.resolve({ mustGo: ['feature'], mustStay: ['later'], trap: 'Keep later work', files: input.allowedFiles, traceId: 'plan' });
    },
    inspectUndo: () => { tick(1000); return Promise.resolve({ verdict: 'no_objection', sawWholeDiff: true, traceId: 'inspect' }); },
    writeHeadline: () => Promise.resolve({ headline: 'Night', sentence: 'Checks finished.', source: 'template', reason: 'fixture' }),
  };
  const sonar: Tools['sonar'] = {
    assertProject: () => Promise.resolve(), waitForPullRequest: () => Promise.resolve(),
    gate: input => Promise.resolve({ status: pulls.get(input.number)?.headRefName.includes('/canary-') ? 'ERROR' : 'OK', conditions: [], newLines: 1 }),
    issues: () => Promise.resolve([]),
  };
  const tirion: Tools['tirion'] = async options => {
    tick(1000);
    const file = options.edit[0];
    if (!file) throw new Error('Missing edit path');
    const count = (calls.get(file) ?? 0) + 1;
    calls.set(file, count); tasks.push(options.task);
    const text = file.includes('conflict') ? conflictUndo : original;
    await writeFile(join(options.folder, file), file.includes('retry') && count === 1
      ? 'export const value = 1;\nexport const extra = 2;\n' : text);
    options.onUsage?.(17);
    return { kind: 'finished', sessionId: 'joined-session', finalText: 'Removed the feature. Kept later work.',
      toolCalls: [], denials: [], sandboxDegraded: false, lingering: false, durationMs: 1,
      usage: { run: { tokens: 1, microDollars: 17 }, session: { tokens: 1, microDollars: 17 } } };
  };
  return { github, crew, sonar, tirion, calls, tasks };
}
