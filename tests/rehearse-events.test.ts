import { expect, test } from 'vitest';
import { baselineOf, compare } from '../src/rehearse/baseline.js';
import { redactRecords } from '../src/rehearse/suite.js';
import { createRedactor } from '../src/redact.js';
import { parseEvents, testKey } from '../src/rehearse/events.js';
import { splitTests } from '../src/rehearse/test-blocks.js';
import { dequeue, encode, file, pass, record, summary } from './fixtures/results.js';

test('Nested names retain their parents and punctuation', () => {
  const parent = 'parent > # "';
  const result = parseEvents(encode([dequeue(parent), dequeue('child', 1), pass('child', 1),
    { type: 'test:pass', name: parent, nesting: 0, line: 1, kind: 'suite' }, summary()]));
  expect(result.complete).toBe(true);
  expect(result.tests).toMatchObject([{ name: 'child', parents: [parent], path: `${parent} > child` }]);
});

test('Two tests with the same name have different identities', () => {
  const result = parseEvents(encode([dequeue('same'), pass('same'), dequeue('same'), pass('same'), summary(2)]));
  expect(result.complete).toBe(true);
  expect(result.tests.map(testKey)).toEqual(['["same",1]', '["same",2]']);
});

test('Five equal names retain every occurrence', () => {
  const events = Array.from({ length: 5 }, () => [dequeue('same'), pass('same')]).flat();
  const result = parseEvents(encode([...events, summary(5)]));
  expect(result.complete).toBe(true);
  expect(result.tests.map(entry => entry.occurrence)).toEqual([1, 2, 3, 4, 5]);
});

test('A suite that fails because of its children is not a test', () => {
  const result = parseEvents(encode([dequeue('suite'), dequeue('child', 1), pass('child', 1),
    { type: 'test:fail', name: 'suite', nesting: 0, line: 1, kind: 'suite', error: 'subtestsFailed' }, summary()]));
  expect(result.complete).toBe(true);
  expect(result.tests.map(entry => entry.name)).toEqual(['child']);
});

test('A torn last line makes an otherwise complete run incomplete', () => {
  const text = encode([dequeue('works'), pass('works'), summary()]);
  expect(parseEvents(text + '\n{"type":').complete).toBe(false);
  expect(parseEvents(text + '\n{"type":').tests).toHaveLength(1);
});

test('A run that ends before its summary is incomplete', () => {
  const result = parseEvents(encode([dequeue('works'), pass('works')]));
  expect(result.complete).toBe(false);
  expect(result.tests[0]?.status).toBe('pass');
});

test('A hang retains the last running test', () => {
  const result = parseEvents(encode([dequeue('first'), pass('first'), dequeue('hang', 0, 9)]));
  expect(result.complete).toBe(false);
  expect(result.running).toMatchObject({ name: 'hang', line: 9, status: 'unfinished' });
});

test('A timed out test remains identifiable after a failure event', () => {
  const result = parseEvents(encode([dequeue('hang'),
    { type: 'test:fail', name: 'hang', nesting: 0, line: 1, kind: 'test', error: 'testTimeoutFailure' }]));
  expect(result.timedOut).toBe(true);
  expect(result.running?.name).toBe('hang');
});

test('Declarations inside strings and comments are not tests', () => {
  const parts = splitTests("const fake = 'test( fake';\n// test('fake', () => {});\ntest('real', () => {});\n");
  expect(parts.blocks.map(block => block.name)).toEqual(['real']);
});

test('A suite hook failure survives alongside a known red child', () => {
  const events = (error: string) => encode([dequeue('stable'), pass('stable'), dequeue('suite'), dequeue('known red', 1),
    { type: 'test:fail', name: 'known red', nesting: 1, line: 1, kind: 'test', error: 'assertion' },
    { type: 'test:fail', name: 'suite', nesting: 0, line: 1, kind: 'suite', error },
    { type: 'test:summary', counts: { tests: 2, passed: 1, failed: 1, skipped: 0, todo: 0, suites: 1 } }]);
  const first = parseEvents(events('subtestsFailed'));
  const last = parseEvents(events('hookFailed'));
  expect(last.complete).toBe(true);
  const baseline = baselineOf({ files: [file(first.tests)] }, { files: [file(first.tests)] });
  expect(compare({ files: [file(last.tests)] }, baseline).differences).toMatchObject([{ kind: 'new-failure', test: { name: 'suite', failureType: 'hookFailed' } }]);
});

test('Redacted equal test paths are numbered after redaction, including parents', () => {
  const secrets = ['first-secret-value', 'second-secret-value'];
  const tests = secrets.map(name => record(name, 'pass', { parents: [name], path: `${name} > ${name}` }));
  const records = redactRecords(tests, createRedactor(secrets));
  expect(records.map(testKey)).toEqual(['["[redacted]","[redacted]",1]', '["[redacted]","[redacted]",2]']);
  const suite = { files: [file(records)] };
  expect(baselineOf(suite, suite).files[0]?.tests).toHaveLength(2);
});
