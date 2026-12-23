import { test, vi } from 'vitest';
import { equalTitleLoop, equalTitles } from './fixtures/guard-equal-titles.js';

vi.setConfig({ testTimeout: 90_000 });
test.each([
  ['restored title', true], ['restored title', false],
  ['existing key', true], ['existing key', false],
] as const)('Equal titles follow their own row origins: %s skipped=%s', equalTitles);
test('A one-row loop keeps names and duplicate occurrences through a suite rename', equalTitleLoop);
