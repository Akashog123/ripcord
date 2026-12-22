import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { measureBaseline } from '../src/rehearse/baseline.js';
import { runSuite } from '../src/rehearse/suite.js';
import { target, withRepo } from './fixtures/repo.js';
import { file, record } from './fixtures/results.js';

vi.setConfig({ testTimeout: 90_000 });

vi.mock('../src/rehearse/suite.js', async original => ({
  ...await original<typeof import('../src/rehearse/suite.js')>(), runSuite: vi.fn(),
}));

test('A baseline check that cannot load stops the survey and names the check', async () => {
  await withRepo(async repo => {
    vi.mocked(runSuite).mockResolvedValueOnce({ files: [file()] });
    await expect(measureBaseline({ hub: repo.hub, base: repo.head, root: join(repo.root, 'baseline'),
      target: { ...target, checks: [{ name: 'lint', args: ['missing-lint-entry.mjs'] }] } }))
      .rejects.toThrow('The check "lint" cannot start:');
    expect(runSuite).toHaveBeenCalledTimes(1);
  });
});

test('A measured code diagnostic is preserved as a named red baseline check', async () => {
  await withRepo(async repo => {
    vi.mocked(runSuite).mockResolvedValueOnce({ files: [file()] }).mockResolvedValueOnce({ files: [file()] });
    const baseline = await measureBaseline({ hub: repo.hub, base: repo.head, root: join(repo.root, 'baseline'),
      target: { ...target, checks: [{ name: 'lint', args: ['-e', 'console.error("Invalid assignment"); process.exitCode = 1;'] }] } });
    expect(baseline.redChecks).toEqual(['lint']);
    expect(baseline.checks).toMatchObject([{ name: 'lint', passed: false, exitCode: 1 }]);
  });
});

test.each(['hung', 'crashed'] as const)('A baseline file that %s once is not rehabilitated by a passing retry', async state => {
  await withRepo(async repo => {
    const stable = Array.from({ length: 19 }, (_, index) => file([record()], { file: `test/stable-${String(index)}.mjs` }));
    const flaky = file([record()], { file: 'test/flaky.mjs' });
    vi.mocked(runSuite).mockResolvedValueOnce({ files: [...stable, { ...flaky, state }] })
      .mockResolvedValueOnce({ files: [...stable, flaky] }).mockResolvedValueOnce({ files: [flaky] });
    const result = await measureBaseline({ hub: repo.hub, base: repo.head, root: join(repo.root, 'baseline'), target });
    expect(result.excluded).toEqual([{ file: flaky.file, reason: 'did not complete in 1 of 3 runs' }]);
    expect(result.files.map(entry => entry.file)).not.toContain(flaky.file);
    expect(runSuite).toHaveBeenCalledTimes(3);
  });
});
