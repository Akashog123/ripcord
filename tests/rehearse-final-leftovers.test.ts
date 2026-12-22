import { test, vi } from 'vitest';
import { commaOwnCredit, conditionalOwnCredit, deletedBesideEdit, laterDeletedOuter, loopSuiteAliases,
  ownedDepthShift, removedHelperSubtests } from './fixtures/guard-final-leftovers.js';

vi.setConfig({ testTimeout: 90_000 });
test.each(['before', 'after', 'comment'] as const)('A deleted older test is required beside a later-edited replacement: %s', deletedBesideEdit);
test.each(['win', 'platform', 'describe'] as const)('An owned condition is not a later depth shift: %s', ownedDepthShift);
test('An owned conditional copy cannot pay for an unconditional older assertion', conditionalOwnCredit);
test('A moved table row with a later comma cannot pay for its original place', commaOwnCredit);
test('A later-deleted outer test excuses its already-deleted subtest', laterDeletedOuter);
test('Dynamic loop titles are aliased after unwrapping, not ignored', loopSuiteAliases);
test('Removing an introduced test also permits its older-helper subtests to be missing', removedHelperSubtests);
