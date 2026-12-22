import type { Comparison, Difference } from '../../src/rehearse/baseline.js';
import { testKey, type TestRecord } from '../../src/rehearse/events.js';
import type { FileResult } from '../../src/rehearse/suite.js';

export function record(name = 'works', status: TestRecord['status'] = 'pass', extra: Partial<TestRecord> = {}): TestRecord {
  return { name, path: name, parents: [], line: 3, occurrence: 1, status,
    failureType: status === 'fail' ? 'assertion' : null, message: null, ...extra };
}
export function file(tests = [record()], extra: Partial<FileResult> = {}): FileResult {
  return { file: 'test/a.mjs', state: 'complete', tests, running: null, output: '', exitCode: 0, ...extra };
}
export function difference(test = record('own', 'fail'), extra: Partial<Difference> = {}): Difference {
  return { file: 'test/a.mjs', key: testKey(test), test, kind: 'fail', ...extra };
}
export function comparison(differences: Difference[] = []): Comparison { return { differences, ignored: [] }; }
export const encode = (events: object[]): string => events.map(event => JSON.stringify(event)).join('\n');
export const dequeue = (name: string, nesting = 0, line = 1): object => ({ type: 'test:dequeue', name, nesting, line });
export const pass = (name: string, nesting = 0, line = 1): object => ({ type: 'test:pass', name, nesting, line, kind: 'test' });
export const summary = (tests = 1): object => ({ type: 'test:summary', counts: { tests, passed: tests, failed: 0, skipped: 0, todo: 0 } });
