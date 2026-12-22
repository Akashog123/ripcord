import { expect, test } from 'vitest';
import { measureGuard } from './fixtures/guard-performance.js';

test.each([false, true])('All four rules finish in three seconds, with restored controls: %s', restored => {
  const measured = measureGuard(restored);
  expect(measured.problems).toEqual([]);
  expect(measured.elapsed).toBeLessThan(3000);
});
