import { test, vi } from 'vitest';
import { renamedAssertion, renamedOuterChildren, renamedOuterDeletion, renamedSuite,
  sameTitleDifferentParents } from './fixtures/guard-renames.js';
import { laterDeletedOuter } from './fixtures/guard-final-leftovers.js';

vi.setConfig({ testTimeout: 90_000 });
test('A later title does not excuse an unrestored assertion', renamedAssertion);
test('A later outer title does not excuse a deleted subtest', renamedOuterDeletion);
test('A later deletion under B does not excuse a deleted test under A', sameTitleDifferentParents);
test('A genuinely later-deleted outer test still excuses its deleted subtest', laterDeletedOuter);
test.each([
  [false, 'pass'], [true, 'pass'], [false, 'fail'], [true, 'fail'],
] as const)('A restored suite name is compared, including later tests: later=%s status=%s', renamedSuite);
test.each(['pass', 'skip'] as const)('Children of a restored outer title are compared: %s', renamedOuterChildren);
