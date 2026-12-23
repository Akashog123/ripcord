import { test, vi } from 'vitest';
import { removedHelperChildren, shiftedSuite, survivingChild, unwrappedSuites } from './fixtures/guard-row-identity.js';

vi.setConfig({ testTimeout: 90_000 });
test.each(['own above', 'later above', 'deleted above'] as const)(
  'A renamed suite follows its test rows with %s', shiftedSuite);
test('Unwrapping older sibling suites preserves their test identities', unwrappedSuites);
test.each(['skip', 'conditional', 'pass', 'fail'] as const)(
  'A surviving later child remains compared after restoring its outer title: %s', survivingChild);
test('Removing an own caller excuses children made by an older helper', removedHelperChildren);
