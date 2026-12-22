import { dirname, join } from 'node:path';
import { runChecks, type CheckResult } from './checks.js';
import type { Hub } from '../git/hub.js';
import { Verdict } from '../durable/errors.js';
import type { Recounted } from './own-tests.js';
import { failureSignature, testKey, type TestRecord } from './events.js';
import { runSuite, type FileResult, type SuiteOptions, type SuiteResult } from './suite.js';

export interface TestIdentity { file: string; key: string; test: TestRecord }
export interface Baseline {
  files: FileResult[]; knownRed: TestIdentity[]; unstable: TestIdentity[];
  excluded: { file: string; reason: string }[]; checks: CheckResult[]; redChecks: string[];
}
export interface Difference {
  file: string; key: string | null; test: TestRecord | null;
  kind: 'fail' | 'skip' | 'todo' | 'missing' | 'file' | 'changed-failure' | 'new-failure';
}
export interface Comparison { differences: Difference[]; ignored: TestIdentity[]; unclear?: string[] }

function signature(test: TestRecord | undefined): string {
  return test ? JSON.stringify([test.status, failureSignature(test)]) : 'missing';
}

export function isFailure(test: TestRecord): boolean {
  return (test.status === 'fail' || test.status === 'unfinished') && test.failureType !== 'subtestsFailed';
}

function classifyFile(first: FileResult, second: FileResult, baseline: Baseline): void {
  const left = new Map(first.tests.map(test => [testKey(test), test]));
  const right = new Map(second.tests.map(test => [testKey(test), test]));
  const stable: TestRecord[] = [];
  for (const key of new Set([...left.keys(), ...right.keys()])) {
    const a = left.get(key);
    const b = right.get(key);
    const test = a ?? b;
    if (!test) continue;
    const identity = { file: first.file, key, test };
    if (signature(a) !== signature(b)) baseline.unstable.push(identity);
    else {
      stable.push(test);
      if (isFailure(test)) baseline.knownRed.push(identity);
    }
  }
  baseline.files.push({ ...first, tests: stable });
}

export function baselineOf(a: SuiteResult, b: SuiteResult, checks: CheckResult[] = []): Baseline {
  const baseline: Baseline = { files: [], knownRed: [], unstable: [], excluded: [], checks, redChecks: checks.filter(check => !check.passed).map(check => check.name) };
  const first = new Map(a.files.map(file => [file.file, file]));
  const second = new Map(b.files.map(file => [file.file, file]));
  const names = [...new Set([...first.keys(), ...second.keys()])].sort((a, b) => a.localeCompare(b));
  for (const file of names) {
    const left = first.get(file);
    const right = second.get(file);
    if (!left || !right || left.state !== 'complete' || right.state !== 'complete') {
      baseline.excluded.push({ file, reason: left?.baselineIssue ?? right?.baselineIssue
        ?? `${left?.state ?? 'missing'}/${right?.state ?? 'missing'}` });
      continue;
    }
    classifyFile(left, right, baseline);
  }
  if (baseline.excluded.length > names.length * 0.05) throw new Verdict({ reason: 'Too many baseline files did not complete', excluded: baseline.excluded });
  if (!baseline.files.some(file => file.tests.some(test => test.status === 'pass'))) throw new Verdict({ reason: 'No stable baseline test passes' });
  return baseline;
}

interface BaselineOptions extends Omit<SuiteOptions, 'folder'> { hub: Hub; base: string; root: string; nodeModules?: string }

async function retryBaseline(run: SuiteResult, other: SuiteResult, options: BaselineOptions): Promise<SuiteResult> {
  const files: FileResult[] = [];
  for (const file of run.files) {
    if (file.state === 'complete') { files.push(file); continue; }
    const folder = await options.hub.folder(options.base, { root: options.root, label: 'baseline-retry' });
    try {
      const retry = await runSuite({ ...options, folder, files: [file.file], concurrency: 1, baseline: other });
      const incomplete = [file, other.files.find(entry => entry.file === file.file), retry.files[0]]
        .filter(entry => !entry || entry.state !== 'complete').length;
      files.push({ ...file, baselineIssue: `did not complete in ${String(incomplete)} of 3 runs` });
    } finally { await options.hub.close(folder); }
  }
  return { ...run, files };
}

export async function measureBaseline(options: BaselineOptions): Promise<Baseline> {
  const runs: SuiteResult[] = [];
  let checks: CheckResult[] = [];
  for (let index = 0; index < 2; index++) {
    const folder = await options.hub.folder(options.base, { root: options.root, label: 'baseline' });
    try {
      runs.push(await runSuite({ ...options, folder }));
      if (index === 0) checks = await runChecks({ ...options, folder,
        nodeModules: options.nodeModules ?? join(dirname(options.root), 'node_modules') });
    } finally { await options.hub.close(folder); }
  }
  const [a, b] = runs;
  if (!a || !b) throw new Error('Baseline measurements are missing');
  return baselineOf(await retryBaseline(a, b, options), await retryBaseline(b, a, options), checks);
}

function testDifference(before: TestRecord, after: TestRecord | undefined): Difference['kind'] | undefined {
  if (!after) return before.status === 'pass' || isFailure(before) ? 'missing' : undefined;
  if (after.failureType === 'subtestsFailed') return undefined;
  if (before.status === 'pass' && after.status !== 'pass') return after.status === 'unfinished' ? 'fail' : after.status;
  if (isFailure(after) && !isFailure(before)) return 'fail';
  if (isFailure(before) && isFailure(after) && failureSignature(before) !== failureSignature(after)) return 'changed-failure';
  return undefined;
}

function recountedNames(name: string, line: Recounted): string[] {
  const old = line.old.match(/\d+/gu) ?? [];
  const next = line.new.match(/\d+/gu) ?? [];
  if (!old.length || old.length !== next.length || old.every((value, index) => value === next[index])) return [];
  const numbers = name.match(/\d+/gu) ?? [];
  const names: string[] = [];
  for (let start = 0; start <= numbers.length - old.length; start++) {
    if (!old.every((value, index) => value === numbers[start + index])) continue;
    let index = 0;
    names.push(name.replace(/\d+/gu, value => {
      const replacement = index >= start && index < start + old.length ? next[index - start] ?? value : value;
      index++;
      return replacement;
    }));
  }
  return names;
}

export function recountedBaseline(suite: SuiteResult, baseline: Baseline, recounted: readonly Recounted[]): Baseline {
  const aliases = new Map<string, TestRecord>();
  const files = baseline.files.map(before => {
    const after = suite.files.find(file => file.file === before.file);
    if (!after) return before;
    const known = new Set(before.tests.map(testKey));
    const present = new Set(after.tests.map(testKey));
    const available = after.tests.filter(test => !known.has(testKey(test)));
    const tests = before.tests.map(test => {
      if (present.has(testKey(test))) return test;
      const names = recounted.filter(line => line.file === before.file).flatMap(line => recountedNames(test.name, line));
      const index = available.findIndex(next => names.includes(next.name)
        && JSON.stringify(next.parents) === JSON.stringify(test.parents));
      const next = available[index];
      if (!next) return test;
      available.splice(index, 1);
      const renamed = { ...test, name: next.name, path: next.path, occurrence: next.occurrence };
      aliases.set(`${before.file}:${testKey(test)}`, renamed);
      return renamed;
    });
    return { ...before, tests };
  });
  const knownRed = baseline.knownRed.map(entry => {
    const test = aliases.get(`${entry.file}:${entry.key}`);
    return test ? { ...entry, key: testKey(test), test } : entry;
  });
  return { ...baseline, files, knownRed };
}

function compareTests(before: FileResult, after: FileResult, allowed: Set<string>): Difference[] {
  const tests = new Map(after.tests.map(test => [testKey(test), test]));
  const differences: Difference[] = [];
  for (const test of before.tests) {
    const key = testKey(test);
    const current = tests.get(key);
    if (!current && (allowed.has(key) || allowed.has(`${before.file}:${key}`))) continue;
    const kind = testDifference(test, current);
    if (kind) differences.push({ file: before.file, key, test: current ?? test, kind });
  }
  return differences;
}

function unexpected(after: FileResult, baseline: Baseline): Difference[] {
  const before = baseline.files.find(file => file.file === after.file);
  const known = new Set(before?.tests.map(testKey));
  const ignored = new Set(baseline.unstable.filter(test => test.file === after.file).map(test => test.key));
  const failures = after.tests.filter(test => !known.has(testKey(test)) && !ignored.has(testKey(test)) && isFailure(test));
  const differences: Difference[] = failures.map(test => ({ file: after.file, key: testKey(test), test, kind: 'new-failure' }));
  if (!before && after.state !== 'complete') {
    differences.push({ file: after.file, key: null, test: null, kind: 'new-failure' });
  }
  return differences;
}

function compareFile(before: FileResult, after: FileResult | undefined, allowed: Set<string>, run: 'a' | 'b'): Difference[] {
  if (allowed.has(before.file) && !after) return [];
  const differences: Difference[] = [];
  if (!after || after.state !== 'complete') differences.push({ file: before.file,
    key: after?.running ? testKey(after.running) : null, test: after?.running ?? null, kind: 'file' });
  if (!after) return differences;
  const tests = compareTests(before, after, allowed);
  const explained = after.state === 'complete' && tests.some(test => test.kind === 'fail');
  if (run === 'b' && after.note === 'did not exit' && before.note !== 'did not exit' && !explained) {
    differences.push({ file: before.file, key: null, test: null, kind: 'file' });
  }
  return [...differences, ...tests];
}

export function compare(suite: SuiteResult, baseline: Baseline, removed: readonly string[] = [], run: 'a' | 'b' = 'b'): Comparison {
  const files = new Map(suite.files.map(file => [file.file, file]));
  const differences: Difference[] = [];
  const allowed = new Set(removed);
  for (const before of baseline.files) {
    differences.push(...compareFile(before, files.get(before.file), allowed, run));
  }
  const excluded = new Set(baseline.excluded.map(file => file.file));
  for (const after of suite.files) if (!excluded.has(after.file)) differences.push(...unexpected(after, baseline));
  return { differences, ignored: baseline.unstable };
}
