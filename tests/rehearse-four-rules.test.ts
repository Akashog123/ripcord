import { expect, test, vi } from 'vitest';
import { Verdict } from '../src/durable/errors.js';
import { commaCases, completenessCases, depthCases, neighbouring, newFileCases, ownershipCases, withGuardCase, wrapperCases } from './fixtures/four-rules.js';

vi.setConfig({ testTimeout: 90_000 });

test.each([...completenessCases, ...depthCases, ...wrapperCases, ...commaCases, ...newFileCases, ...ownershipCases])('$name', async scenario => {
  await withGuardCase(scenario, checked => {
    if (scenario.accepted) expect(checked.problems).toEqual([]);
    else expect(checked.problems.length).toBeGreaterThan(0);
    if (scenario.second) expect(checked.problems.some(problem => problem.startsWith('test/b.mjs:'))).toBe(true);
    if (scenario.name.includes('cannot enclose')) {
      const line = (scenario.candidate ?? '').split('\n').findIndex(row => row.trim() === 'later();') + 4;
      expect(checked.problems).toContain(`test/a.mjs:${String(line)}: "later();" now stands inside a block or comment that did not contain it.`);
    }
  });
});

test('runWitness refuses the omitted neighbouring older test before measuring a suite', async () => {
  await withGuardCase(neighbouring, async (_checked, witness) => {
    const rejected = witness();
    await expect(rejected).rejects.toThrow(Verdict);
    await expect(rejected).rejects.toMatchObject({ evidence: { reason: 'Test edits are not allowed' } });
  });
});
