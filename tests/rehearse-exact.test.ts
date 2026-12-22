import { expect, test } from 'vitest';
import { baselineOf, compare } from '../src/rehearse/baseline.js';
import { checkTests } from '../src/rehearse/own-tests.js';
import { runSuite } from '../src/rehearse/suite.js';
import { traceOf } from '../src/rehearse/trace.js';
import { judge, removedTests } from '../src/rehearse/witness.js';
import { exactCases, foreignExact, withExactCase } from './fixtures/exact-cases.js';
import { comparison } from './fixtures/results.js';
import { target, withFolder } from './fixtures/repo.js';

test.each(exactCases)('Git exact undo is accepted: $name', async scenario => {
  await withExactCase(scenario, async ({ repo, change, base, final }) => {
    const before = await withFolder(repo, base, folder => runSuite({ folder, target }));
    const baseline = baselineOf(before, before);
    for (const options of [{}, { baseline }]) {
      expect(await checkTests({ hub: repo.hub, base, after: final, change, ...options })).toEqual({ problems: [], added: [] });
    }
    const trace = await traceOf({ hub: repo.hub, base, candidate: final, change, files: [], gitCommit: final });
    expect(trace).toMatchObject({ left: [], dropped: [], added: [], untraceable: [], notRestored: [], olderLost: [], outside: [], sameAsGit: true });
    const after = await withFolder(repo, final, folder => runSuite({ folder, target }));
    const removed = await removedTests({ hub: repo.hub, base, final, change, baseline });
    const result = await judge({ hub: repo.hub, base, change, baseline, a: comparison(), b: compare(after, baseline, removed) });
    expect(['exact', 'silent']).toContain(result.verdict);
  });
}, 90_000);

test.each(exactCases)('Foreign assertion is reported with file and line: $name', async scenario => {
  await withExactCase(scenario, async ({ repo, change, base, final, expected }) => {
    const before = await withFolder(repo, base, folder => runSuite({ folder, target }));
    const baseline = baselineOf(before, before);
    const after = await foreignExact(repo, final, expected);
    const line = expected.split('\n').findIndex(row => row.includes('assert.equal(1, 1)')) + 1;
    for (const options of [{}, { baseline }]) {
      const checked = await checkTests({ hub: repo.hub, base, after, change, ...options });
      expect(checked.problems.some(problem => problem.includes(`test/a.mjs:${String(line)}:`))).toBe(true);
    }
  });
}, 90_000);
