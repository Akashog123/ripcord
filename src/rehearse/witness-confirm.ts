import type { Hub } from '../git/hub.js';
import type { Target } from '../target/target.js';
import { compare, type Baseline, type Comparison, type Difference, type TestIdentity } from './baseline.js';
import { failureSignature, testKey } from './events.js';
import { assertAvailable, runSuite, type SuiteOptions } from './suite.js';

export function identity(difference: Difference): string { return JSON.stringify([difference.file, difference.key]); }

export function baselinePassed(difference: Difference, baseline: Baseline): boolean {
  return baseline.files.find(file => file.file === difference.file)?.tests
    .some(test => testKey(test) === difference.key && test.status === 'pass') ?? false;
}

export function notices(a: Comparison, b: Comparison, baseline: Baseline): Difference[] {
  const damage = new Set(b.differences.map(identity));
  return a.differences.filter(difference => !damage.has(identity(difference)) && baselinePassed(difference, baseline)
    && difference.kind === 'fail' && difference.test?.status === 'fail' && difference.test.failureType !== null
    && difference.test.failureType !== 'testTimeoutFailure' && difference.test.failureType !== 'cancelledByParent');
}

function signature(comparison: Comparison): string {
  return JSON.stringify(comparison.differences.map(difference => [identity(difference), difference.kind,
    difference.test ? failureSignature(difference.test) : null]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

async function remeasure(options: SuiteOptions & { baseline: Baseline; removed?: readonly string[]; runA?: boolean }, file: string): Promise<Comparison> {
  const suite = await runSuite({ ...options, files: [file], concurrency: 1 });
  const measured = suite.files[0];
  if (measured) assertAvailable({ exitCode: measured.exitCode, stdout: measured.output, stderr: '' });
  return compare(suite, { ...options.baseline, files: options.baseline.files.filter(entry => entry.file === file) }, options.removed, options.runA ? 'a' : 'b');
}

function newlyIgnored(first: Comparison, last: Comparison): TestIdentity[] {
  const remaining = new Set(last.differences.map(identity));
  return first.differences.flatMap(difference => !remaining.has(identity(difference)) && difference.test && difference.key
    ? [{ file: difference.file, key: difference.key, test: difference.test }] : []);
}

export async function confirm(options: SuiteOptions & {
  comparison: Comparison; baseline: Baseline; removed?: readonly string[];
}): Promise<Comparison> {
  const files = [...new Set(options.comparison.differences.map(difference => difference.file))].sort((a, b) => a.localeCompare(b));
  const differences: Difference[] = [];
  const ignored = [...options.comparison.ignored];
  const unclear = [...options.comparison.unclear ?? []];
  for (const file of files) {
    const first = { differences: options.comparison.differences.filter(entry => entry.file === file), ignored: [] };
    let last = await remeasure(options, file);
    const incomplete = [...first.differences, ...last.differences].some(entry => entry.kind === 'file');
    if (incomplete && signature(first) !== signature(last)) unclear.push(file);
    if (last.differences.length && signature(last) !== signature(first)) {
      const third = await remeasure(options, file);
      if (signature(third) !== signature(last)) unclear.push(file);
      last = third;
    }
    differences.push(...last.differences);
    ignored.push(...newlyIgnored(first, last));
  }
  return { differences, ignored, unclear };
}

interface ConfirmationOptions extends Omit<SuiteOptions, 'folder'> { hub: Hub; root: string; baseline: Baseline; target: Target }
export async function confirmNotices(a: Comparison, b: Comparison, commit: string, options: ConfirmationOptions): Promise<Comparison> {
  const pending = notices(a, b, options.baseline);
  if (!pending.length) return a;
  const stable = new Set<string>();
  const unclear = [...a.unclear ?? []];
  const files = [...new Set(pending.map(difference => difference.file))].sort((left, right) => left.localeCompare(right));
  const folder = await options.hub.folder(commit, { root: options.root, label: 'confirm-notice' });
  try {
    for (const file of files) {
      const rerun = await remeasure({ ...options, folder, runA: true }, file);
      for (const difference of notices(rerun, b, options.baseline)) {
        const original = pending.find(entry => identity(entry) === identity(difference));
        if (original?.test && difference.test && failureSignature(original.test) === failureSignature(difference.test)) {
          stable.add(identity(difference));
        } else unclear.push(file);
      }
      if (rerun.differences.some(entry => entry.kind === 'file' || entry.kind === 'new-failure')) unclear.push(file);
    }
  } finally { await options.hub.close(folder); }
  const unstable = pending.filter(difference => !stable.has(identity(difference)));
  const removed = new Set(unstable.map(identity));
  return { differences: a.differences.filter(difference => !removed.has(identity(difference))), unclear,
    ignored: [...a.ignored, ...unstable.flatMap(difference => difference.test && difference.key
      ? [{ file: difference.file, key: difference.key, test: difference.test }] : [])] };
}
