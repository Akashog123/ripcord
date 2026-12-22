import { dirname, join } from 'node:path';
import { compareChecks, runChecks, type CheckResult } from './checks.js';
import type { Change } from '../changes/history.js';
import type { Hub } from '../git/hub.js';
import { matches, type Target } from '../target/target.js';
import { baselinePassed, confirm, confirmNotices, notices } from './witness-confirm.js';
export { confirm } from './witness-confirm.js';
import { compare, recountedBaseline, type Baseline, type Comparison, type Difference, type TestIdentity } from './baseline.js';
import { failureSignature, testKey, type TestRecord } from './events.js';
import { blame, introduced, meaningful, origin, readVersion, type BlameLine } from './git-data.js';
import { runSuite, type SuiteResult } from './suite.js';
import { declarationKey, declaredTests, testSpans, type Declaration } from './test-blocks.js';
import { omittedTestRows, type PreservationOrigins } from './test-preservation.js';
import { declarationIndex, matchingDeclaration } from './test-matching.js';
import { followFiles } from './trace-files.js';
import { attributeDamage } from './witness-author.js';
import { checkTests } from './own-tests.js';
import { Verdict } from '../durable/errors.js';

export interface Damage extends Difference { age: 'later' | 'older'; commit: string | null; title: string | null }
export interface Witness {
  noticed: Difference[]; damage: Damage[]; added: number;
  verdict: 'exact' | 'silent' | 'tangled' | 'damaged' | 'unclear'; unstable: TestIdentity[];
  checks: CheckResult[];
}
export interface SuiteNumbers { passed: number; failed: number; skipped: number; knownRed: number; same: number; files: number; durationMs: number }
interface JudgeOptions { a: Comparison; b: Comparison; change: Change; base: string; hub: Hub; baseline: Baseline; bBaseline?: Baseline; checks?: CheckResult[] }

async function addedTests(hub: Hub, change: Change): Promise<number> {
  let count = 0;
  for (const file of change.files.tests) {
    const before = new Set(declaredTests(await readVersion(hub, change.parent, file) ?? '').map(declarationKey));
    count += declaredTests(await readVersion(hub, change.commit, file) ?? '').filter(test => !test.suite && !before.has(declarationKey(test))).length;
  }
  return count;
}

function noticeComparison(comparison: Comparison, baseline: Baseline, recounted: Baseline): Comparison {
  const keys = new Map<string, string>();
  for (const before of baseline.files) {
    const after = recounted.files.find(file => file.file === before.file)?.tests ?? [];
    before.tests.forEach((test, index) => {
      const next = after[index];
      if (next && testKey(next) !== testKey(test)) keys.set(`${before.file}:${testKey(next)}`, testKey(test));
    });
  }
  return { ...comparison,
    differences: comparison.differences.map(entry => ({ ...entry, key: keys.get(`${entry.file}:${entry.key ?? ''}`) ?? entry.key })),
    ignored: comparison.ignored.map(entry => ({ ...entry, key: keys.get(`${entry.file}:${entry.key}`) ?? entry.key })) };
}

export async function judge(options: JudgeOptions): Promise<Witness> {
  const noticed = notices(options.a, noticeComparison(options.b, options.baseline, options.bBaseline ?? options.baseline), options.baseline);
  const damage = await attributeDamage(options.b.differences, { ...options, baseline: options.bBaseline ?? options.baseline });
  const unknown = (difference: Difference): boolean => difference.kind === 'file' || difference.kind === 'new-failure'
    || difference.kind === 'changed-failure'
    || (difference.kind === 'fail' && (!(baselinePassed(difference, options.baseline) || baselinePassed(difference, options.bBaseline ?? options.baseline))
      || difference.test?.status !== 'fail' || difference.test.failureType === null
      || difference.test.failureType === 'testTimeoutFailure' || difference.test.failureType === 'cancelledByParent'));
  const unclearA = !noticed.length && (options.a.differences.some(unknown) || options.a.unclear?.length);
  const unclear = options.b.differences.some(unknown) || unclearA
    || options.b.unclear?.length || damage.some(entry => entry.commit === null);
  let verdict: Witness['verdict'] = noticed.length ? 'exact' : 'silent';
  if (damage.length) verdict = damage.some(item => item.age === 'older') ? 'damaged' : 'tangled';
  if (unclear) verdict = 'unclear';
  if (options.checks?.length) verdict = 'damaged';
  const unstable = new Map([...options.a.ignored, ...options.b.ignored].map(test => [`${test.file}:${test.key}`, test]));
  return { noticed, damage, added: await addedTests(options.hub, options.change), verdict, unstable: [...unstable.values()], checks: options.checks ?? [] };
}

interface WitnessOptions {
  hub: Hub; base: string; candidate: string; final: string; change: Change; root: string; target: Target;
  baseline: Baseline; nodeModules?: string; fileTimeoutMs?: number; signal?: AbortSignal;
}

async function measure(commit: string, options: WitnessOptions, files?: readonly string[]): Promise<SuiteResult> {
  const folder = await options.hub.folder(commit, { root: options.root, label: 'witness' });
  try {
    return await runSuite({ folder, target: options.target, baseline: options.baseline, ...(files ? { files } : {}),
      ...(options.fileTimeoutMs ? { fileTimeoutMs: options.fileTimeoutMs } : {}), ...(options.signal ? { signal: options.signal } : {}) });
  } finally { await options.hub.close(folder); }
}

interface Container { test: Declaration; line: number; position: number; origins: Set<string> }
interface ParentChange { before: Declaration; after: Declaration | undefined }

function containers(rows: BlameLine[]): Container[] {
  const text = rows.map(row => row.text).join('\n');
  const spans = new Map(testSpans(text).map(test => [declarationKey(test), test]));
  const positions = new Map<string, number>();
  return declaredTests(text).map(test => {
    const key = JSON.stringify([test.suite, test.parents]);
    const position = positions.get(key) ?? 0;
    positions.set(key, position + 1);
    const span = spans.get(declarationKey(test));
    const line = text.slice(0, test.start).split('\n').length;
    const inside = span ? rows.slice(span.line - 1, span.endLine) : [];
    return { test, line, position, origins: new Set(inside.filter(row => meaningful(row.text)).map(origin)) };
  });
}

function replacement(source: Container, restored: Container[], byOrigin: boolean): number {
  const origins = [...source.origins];
  return restored.findIndex(next => next.test.suite === source.test.suite
    && next.test.parents.length === source.test.parents.length
    && (byOrigin ? origins.some(row => next.origins.has(row)) : next.position === source.position));
}

function matchParents(sources: Container[], restored: Container[]): ParentChange[] {
  const changes = new Map<string, ParentChange>();
  for (const byOrigin of [true, false]) {
    for (const source of sources) {
      const key = declarationKey(source.test);
      if (changes.has(key)) continue;
      const at = replacement(source, restored, byOrigin);
      const after = restored[at];
      if (!after) continue;
      restored.splice(at, 1);
      changes.set(key, { before: source.test, after: after.test });
    }
  }
  for (const source of sources.filter(entry => entry.test.suite)) {
    const key = declarationKey(source.test);
    if (!changes.has(key)) changes.set(key, { before: source.test, after: undefined });
  }
  return [...changes.values()].sort((a, b) => b.before.parents.length - a.before.parents.length);
}

function parentChanges(candidate: BlameLine[], data: PreservationOrigins): ParentChange[] {
  const parent = new Set(containers(data.parent).map(entry => declarationKey(entry.test)));
  const changed = containers(data.changed);
  const current = containers(data.today);
  const today = new Set(current.map(entry => declarationKey(entry.test)));
  const next = containers(candidate);
  const keys = new Set(next.map(entry => declarationKey(entry.test)));
  const restored = next.filter(entry => parent.has(declarationKey(entry.test)) && !today.has(declarationKey(entry.test)));
  const sources = new Map<string, Container>();
  for (const { rows, entries } of [{ rows: data.changed, entries: changed }, { rows: data.today, entries: current }]) {
    const owned = new Set(rows.filter(row => data.own.has(origin(row))).map(row => row.line));
    for (const source of entries) {
      const key = declarationKey(source.test);
      if (parent.has(key) || keys.has(key) || sources.has(key) || !owned.has(source.line)) continue;
      sources.set(key, source);
    }
  }
  return matchParents([...sources.values()], restored);
}

interface RemovedOptions { hub: Hub; base: string; final: string; change: Change; baseline: Baseline }

async function preservationData(options: RemovedOptions, original: string, file: string): Promise<PreservationOrigins> {
  const parent = await blame(options.hub, options.change.parent, original);
  const changed = await blame(options.hub, options.change.commit, original);
  const today = await blame(options.hub, options.base, file);
  return { parent, changed, today, own: introduced(parent, changed) };
}

function unwrappedParents(test: TestRecord, changes: ParentChange[]): string[] {
  let parents = test.parents;
  for (const change of changes) {
    const path = [...change.before.parents, change.before.name];
    if (!path.every((name, index) => parents[index] === name)) continue;
    const restored = change.after ? [...change.after.parents, change.after.name] : change.before.parents;
    parents = [...restored, ...parents.slice(path.length)];
  }
  return parents;
}

export async function unwrappedBaseline(options: RemovedOptions & { suite: SuiteResult }): Promise<Baseline> {
  const aliases = new Map<string, TestRecord>();
  const files = [...options.baseline.files];
  const names = await followFiles(options.hub, options.change.commit, options.base, options.change.files.tests);
  for (const [original, current] of names) {
    const file = current ?? original;
    const index = files.findIndex(entry => entry.file === file);
    const before = files[index];
    const after = options.suite.files.find(entry => entry.file === file);
    if (!before || !after) continue;
    const candidate = await blame(options.hub, options.final, file);
    const changes = parentChanges(candidate, await preservationData(options, original, file));
    const known = new Set(before.tests.map(testKey));
    const present = new Set(after.tests.map(testKey));
    const available = after.tests.filter(test => !known.has(testKey(test)));
    const tests = before.tests.map(test => {
      if (present.has(testKey(test))) return test;
      const parents = unwrappedParents(test, changes);
      if (parents === test.parents) return test;
      const at = available.findIndex(next => next.name === test.name && JSON.stringify(next.parents) === JSON.stringify(parents));
      const next = available[at];
      if (!next) return test;
      available.splice(at, 1);
      const renamed = { ...test, parents: next.parents, path: next.path, occurrence: next.occurrence };
      aliases.set(`${file}:${testKey(test)}`, renamed);
      return renamed;
    });
    files[index] = { ...before, tests };
  }
  const knownRed = options.baseline.knownRed.map(entry => {
    const test = aliases.get(`${entry.file}:${entry.key}`);
    return test ? { ...entry, key: testKey(test), test } : entry;
  });
  return { ...options.baseline, files, knownRed };
}

function below(test: TestRecord, parent: TestRecord): boolean {
  const path = [...parent.parents, parent.name];
  return path.every((name, index) => test.parents[index] === name);
}

export async function removedTests(options: RemovedOptions): Promise<string[]> {
  const removed: string[] = [];
  const names = await followFiles(options.hub, options.change.commit, options.base, options.change.files.tests);
  for (const [original, current] of names) {
    const file = current ?? original;
    const after = await readVersion(options.hub, options.final, file);
    if (after === null) { removed.push(file); continue; }
    const declarations = declaredTests(after);
    const next = new Set(declarations.map(declarationKey));
    const before = declarationIndex(await readVersion(options.hub, options.base, file) ?? '');
    const data = await preservationData(options, original, file);
    const omitted = omittedTestRows(after, data);
    const changes = parentChanges(await blame(options.hub, options.final, file), data);
    const allowed = new Set(data.today.filter(row => omitted.has(row.line) || data.own.has(origin(row))).map(row => row.line));
    const tests = options.baseline.files.find(entry => entry.file === file)?.tests ?? [];
    const missing: TestRecord[] = [];
    for (const test of tests) {
      const declaration = matchingDeclaration(before, test);
      const present = next.has(declarationKey(test)) || (declaration && next.has(declarationKey(declaration)));
      if (!present && allowed.has(test.line ?? -1)) missing.push(test);
    }
    for (const test of tests) {
      if (missing.some(parent => parent === test || (below(test, parent) && !changes.some(change => change.after
        && declarationKey(change.before) === declarationKey(parent))))) removed.push(`${file}:${testKey(test)}`);
    }
  }
  return removed;
}

export function suiteNumbers(suite: SuiteResult, baseline: Baseline, noticed: readonly Difference[] = []): SuiteNumbers {
  const previous = new Map<string, TestRecord>(baseline.files.flatMap(file => file.tests.map(test => [`${file.file}:${testKey(test)}`, test] as const)));
  const red = new Set(baseline.knownRed.map(test => `${test.file}:${test.key}`));
  const witnesses = new Set(noticed.map(test => `${test.file}:${test.key ?? ''}`));
  const numbers: SuiteNumbers = { passed: 0, failed: 0, skipped: 0, knownRed: 0, same: 0, files: suite.files.length, durationMs: suite.durationMs ?? 0 };
  const tests = suite.files.flatMap(file => file.tests.map(test => ({ file: file.file, test })));
  for (const { file, test } of tests) {
    const key = `${file}:${testKey(test)}`;
    const before = previous.get(key);
    const same = before?.status === test.status && failureSignature(before) === failureSignature(test);
    if (same && !witnesses.has(key)) numbers.same++;
    if (test.status === 'pass') numbers.passed++;
    else if (test.status === 'skip' || test.status === 'todo') numbers.skipped++;
    else if (test.failureType !== 'subtestsFailed') {
      if (same && red.has(key)) numbers.knownRed++;
      else numbers.failed++;
    }
  }
  return numbers;
}

async function finalChecks(options: WitnessOptions): Promise<CheckResult[]> {
  const folder = await options.hub.folder(options.final, { root: options.root, label: 'checks' });
  try {
    return compareChecks(options.baseline.checks, await runChecks({ ...options, folder, baselineChecks: options.baseline.checks,
      nodeModules: options.nodeModules ?? join(dirname(options.root), 'node_modules') }));
  } finally { await options.hub.close(folder); }
}

export async function runWitness(options: WitnessOptions): Promise<Witness & { suite: SuiteNumbers; checkMinutes?: number }> {
  const { hub, base, final, change, baseline } = options;
  const names = await followFiles(hub, change.commit, base, change.files.tests);
  const testFiles = [...new Set([...change.files.tests, ...[...names.values()].filter((file): file is string => file !== null)])];
  const divergent = (await hub.git.run(['diff', '--name-only', '--no-renames', '-z', options.candidate, final, '--']))
    .split('\0').filter(file => file && !testFiles.includes(file));
  if (divergent.length) throw new Verdict({ reason: 'Candidate and final differ outside the change test files', files: divergent });
  const checked = await checkTests({ hub, base, after: final, change, baseline });
  if (checked.problems.length) throw new Verdict({ reason: 'Test edits are not allowed', problems: checked.problems });
  const todaysTests = await hub.compose({ base: final, take: [{ from: base, paths: testFiles }],
    message: 'Ripcord witness A', author: { name: 'Ripcord', email: 'ripcord@localhost' } });
  const bSuite = await measure(final, options);
  const different = (await hub.git.run(['diff', '--name-only', '--no-renames', '-z', final, todaysTests.commit, '--']))
    .split('\0').filter(file => testFiles.includes(file));
  const files: string[] = [];
  for (const file of different) if (await readVersion(hub, todaysTests.commit, file) !== null) files.push(file);
  const full = testFiles.some(file => !matches(file, options.target.testFiles));
  const partialA = await measure(todaysTests.commit, options, full ? undefined : files);
  const aSuite = { files: [...(full ? [] : bSuite.files.filter(file => !different.includes(file.file))), ...partialA.files]
    .sort((a, b) => a.file.localeCompare(b.file)) };
  let a = compare(aSuite, baseline, [], 'a');
  const bBaseline = await unwrappedBaseline({ ...options, suite: bSuite,
    baseline: recountedBaseline(bSuite, baseline, checked.recounted ?? []) });
  const removed = await removedTests({ ...options, baseline: bBaseline });
  let b = compare(bSuite, bBaseline, removed);
  if (b.differences.length) {
    const folder = await hub.folder(final, { root: options.root, label: 'confirm' });
    try { b = await confirm({ ...options, folder, comparison: b, baseline: bBaseline, removed }); }
    finally { await hub.close(folder); }
  }
  const noticeB = noticeComparison(b, baseline, bBaseline);
  const unstable = new Set([...b.ignored, ...noticeB.ignored].map(test => `${test.file}:${test.key}`));
  a.differences = a.differences.filter(item => !unstable.has(`${item.file}:${item.key ?? ''}`));
  a = await confirmNotices(a, noticeB, todaysTests.commit, { ...options });
  const started = performance.now();
  const checks = await finalChecks(options);
  const checkMinutes = ((bSuite.durationMs ?? 0) + performance.now() - started) / 60_000;
  const witness = await judge({ a, b, change, base, hub, baseline, bBaseline, checks });
  return { ...witness, suite: suiteNumbers(bSuite, bBaseline, witness.noticed), checkMinutes };
}
