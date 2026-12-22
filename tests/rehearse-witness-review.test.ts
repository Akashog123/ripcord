import { test, vi } from 'vitest';
import { editedDeclarationRemoval, misplacedOwnCopy, unwrappedOlderTest } from './fixtures/guard-witness-review.js';

vi.setConfig({ testTimeout: 90_000 });
test('The witness accepts whole introduced-test removal after its declaration was rewritten', editedDeclarationRemoval);
test('Unwrapping an introduced describe preserves its older test, not permission to delete it', unwrappedOlderTest);
test('A retained owned copy in another test cannot pay for an older assertion', misplacedOwnCopy);
