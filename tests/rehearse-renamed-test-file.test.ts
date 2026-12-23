import { test, vi } from 'vitest';
import { renamedTestFile } from './fixtures/guard-renamed-test-file.js';

vi.setConfig({ testTimeout: 90_000 });
test.each(['added', 'strengthened', 'edited', 'other file', 'renamed again', 'old name'] as const)(
  'Renaming a test file refuses only later work on either name: %s', renamedTestFile);
