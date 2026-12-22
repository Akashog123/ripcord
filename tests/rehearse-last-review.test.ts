import { test, vi } from 'vitest';
import { deletedTestCase, laterDeletedTestCase, restoredDepthCase } from './fixtures/guard-last-review.js';

vi.setConfig({ testTimeout: 90_000 });

test.each([false, true])('A test deleted by the change must return with its assertions: nested=%s', deletedTestCase);
test.each([false, true])('A test deleted by a later author stays excused: nested=%s', laterDeletedTestCase);
test.each(['owned condition', 'later condition', 'comment', 'string', 'describe'] as const)(
  'Restored assertions keep their execution depth and code status: %s', restoredDepthCase);
