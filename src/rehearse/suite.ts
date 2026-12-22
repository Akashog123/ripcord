import { mkdtemp, mkdir, readFile, readdir, realpath, rm } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Redactor } from '../redact.js';
import type { Folder } from '../git/hub.js';
import { Unavailable } from '../durable/errors.js';
import { endProcessesUnder } from '../process/leftovers.js';
import { baseEnv, runProcess, type ProcessResult } from '../process/run-process.js';
import { createRedactor } from '../redact.js';
import { matches, type Target } from '../target/target.js';
import { parseEvents, testKey, type TestRecord } from './events.js';

export type { TestRecord } from './events.js';
export interface FileResult {
  file: string; state: 'complete' | 'hung' | 'crashed'; tests: TestRecord[]; running: TestRecord | null;
  output: string; exitCode: number | null; note?: 'did not exit'; baselineIssue?: string;
}
export interface SuiteResult { files: FileResult[]; durationMs?: number }
export interface SuiteOptions {
  folder: string | Pick<Folder, 'path'>; target: Target; files?: readonly string[];
  concurrency?: number; fileTimeoutMs?: number; signal?: AbortSignal;
  baseline?: { files: readonly FileResult[] };
}
let queue: Promise<unknown> = Promise.resolve();

export function runSuite(options: SuiteOptions): Promise<SuiteResult> {
  const operation = queue.then(() => executeSuite(options));
  queue = operation.catch(() => undefined);
  return operation;
}

async function discover(root: string, target: Target, prefix = ''): Promise<string[]> {
  const files: string[] = [];
  for (const entry of await readdir(join(root, prefix), { withFileTypes: true })) {
    if (['node_modules', '.git'].includes(entry.name)) continue;
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await discover(root, target, path));
    else if (entry.isFile() && matches(path, target.testFiles) && matches(path, target.tests)) files.push(path);
  }
  return files;
}

async function containedFile(root: string, file: string): Promise<string> {
  const absolute = await realpath(resolve(root, file));
  const path = relative(await realpath(root), absolute);
  if (!path || isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`)) throw new Error('Test file leaves repository');
  return absolute;
}

export async function eventText(path: string): Promise<string> {
  try { return await readFile(path, 'utf8'); }
  catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return '';
    throw error;
  } finally { await rm(path, { force: true }); }
}

export function redactRecords(tests: readonly TestRecord[], redact: Redactor): TestRecord[] {
  const occurrences = new Map<string, number>();
  return tests.map(test => {
    const redacted = redactRecord(test, redact);
    const key = JSON.stringify([...redacted.parents, redacted.name]);
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    return { ...redacted, occurrence };
  });
}

function redactRecord(test: TestRecord, redact: Redactor): TestRecord {
  return { ...test, name: redact(test.name), path: redact(test.path), parents: test.parents.map(redact),
    message: test.message === null ? null : redact(test.message),
    failureType: test.failureType === null ? null : redact(test.failureType),
    ...(test.errorName === undefined ? {} : { errorName: redact(test.errorName) }),
    ...(typeof test.errorCode === 'string' ? { errorCode: redact(test.errorCode) } : {}) };
}

export function assertAvailable(result: Pick<ProcessResult, 'exitCode' | 'stdout' | 'stderr'>): void {
  if (/VirtualAlloc failed|Zone Allocation failed/iu.test(result.stdout + result.stderr)
    || (result.exitCode !== null && (result.exitCode >>> 0) === 0xC000012D)) {
    throw new Unavailable('The computer ran out of memory while running tests');
  }
}

function fileState(result: ProcessResult, complete: boolean, tests: TestRecord[], timedOut: boolean): FileResult['state'] {
  if (timedOut) return 'hung';
  if (result.timedOut) return complete ? 'complete' : 'hung';
  if (!complete || result.aborted || result.spawnError || result.lingering
    || (result.exitCode !== 0 && !tests.some(test => test.status === 'fail'))) return 'crashed';
  return 'complete';
}

export function reconcileFile(file: FileResult, expected: readonly TestRecord[]): FileResult {
  if (file.state === 'complete') return file;
  const observed = new Map(file.tests.map(test => [testKey(test), test]));
  const missing = expected.filter(test => !observed.has(testKey(test))).map(test => ({
    ...test, status: 'unfinished' as const, failureType: 'unfinished', message: null,
  }));
  const finished = expected.length > 0 && expected.every(test => {
    const result = observed.get(testKey(test));
    return result && result.status !== 'unfinished' && result.failureType !== 'testTimeoutFailure';
  });
  const tests = [...file.tests, ...missing].sort((a, b) => testKey(a).localeCompare(testKey(b)));
  if (file.state === 'hung' && finished && !tests.some(test => test.status === 'unfinished')) {
    return { ...file, tests, state: 'complete', running: null, note: 'did not exit' };
  }
  return { ...file, tests };
}

async function runFile(root: string, file: string, options: SuiteOptions, scratch: string): Promise<FileResult> {
  let absolute: string;
  try { absolute = await containedFile(root, file); }
  catch (error) {
    if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') throw error;
    return { file, state: 'crashed', tests: [], running: null, output: 'Test file is missing', exitCode: null };
  }
  const temporary = await mkdtemp(join(scratch, 'file-'));
  const home = join(temporary, 'home');
  await mkdir(home);
  const events = join(temporary, 'events.jsonl');
  const reporter = new URL('./reporter.mjs', import.meta.url).href;
  const args = options.target.runTest.map(arg => arg.replace('{file}', absolute).replace('{reporter}', reporter));
  const memoryArgs = args.filter(arg => !arg.startsWith('--max-old-space-size='));
  memoryArgs.unshift('--max-old-space-size=512');
  const env = Object.fromEntries(Object.entries(baseEnv(process.env)).filter(([key]) =>
    !/^(?:HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|XDG_.*)$/iu.test(key)));
  Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, RIPCORD_EVENTS: events });
  const redact = createRedactor([]);
  const result = await runProcess({ command: process.execPath, args: memoryArgs, cwd: root, env,
    timeoutMs: options.fileTimeoutMs ?? 30_000, redact,
    ...(options.signal ? { signal: options.signal } : {}) });
  if (result.aborted) throw options.signal?.reason ?? new Error('Suite aborted');
  assertAvailable(result);
  const eventsResult = parseEvents(await eventText(events));
  const redacted = redactRecords(eventsResult.tests, redact);
  const runningIndex = eventsResult.tests.findIndex(test => eventsResult.running && testKey(test) === testKey(eventsResult.running));
  const parsed = { ...eventsResult, tests: redacted,
    running: redacted[runningIndex] ?? null };
  const state = fileState(result, parsed.complete, parsed.tests, parsed.timedOut);
  const measured: FileResult = { file, state, tests: parsed.tests, running: parsed.running, output: result.stdout + result.stderr,
    exitCode: result.exitCode, ...(state === 'complete' && result.timedOut ? { note: 'did not exit' as const } : {}) };
  const expected = options.baseline?.files.find(entry => entry.file === file)?.tests ?? [];
  return reconcileFile(measured, expected);
}

async function cleanupSuite(root: string, scratch: string, signal?: AbortSignal): Promise<void> {
  try {
    try {
      const leftovers = await endProcessesUnder(root);
      if (leftovers.survived.length) throw new Unavailable('Test processes could not be ended');
    } finally { await rm(scratch, { recursive: true, force: true }); }
  } catch (error) {
    if (!signal?.aborted) throw error;
    process.emitWarning(error instanceof Error ? error : new Error('Test process cleanup failed during suite abort'), { code: 'RIPCORD_CLEANUP_FAILED' });
  }
  signal?.throwIfAborted();
}

async function executeSuite(options: SuiteOptions): Promise<SuiteResult> {
  options.signal?.throwIfAborted();
  const started = performance.now();
  const root = resolve(typeof options.folder === 'string' ? options.folder : options.folder.path);
  const concurrency = options.concurrency ?? Math.max(2, Math.min(6, Math.floor(availableParallelism() / 2)));
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new Error('Invalid suite concurrency');
  const files = [...new Set(options.files ?? await discover(root, options.target))].sort((a, b) => a.localeCompare(b));
  const scratch = await mkdtemp(join(root, '.ripcord-suite-'));
  const results: FileResult[] = [];
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < files.length) {
      const file = files[cursor++];
      if (file !== undefined) results.push(await runFile(root, file, options, scratch));
    }
  };
  try {
    const settled = await Promise.allSettled(Array.from({ length: Math.min(concurrency, files.length) }, worker));
    const failure = settled.find(item => item.status === 'rejected');
    if (failure?.status === 'rejected') throw failure.reason;
    options.signal?.throwIfAborted();
    return { files: results.toSorted((a, b) => a.file.localeCompare(b.file)), durationMs: performance.now() - started };
  } finally { await cleanupSuite(root, scratch, options.signal); }
}

export const reporterPath = fileURLToPath(new URL('./reporter.mjs', import.meta.url));
