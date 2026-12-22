import { describe, it } from 'vitest';
import { thirdReviewChecks } from './fixtures/durable-third-review.js';

describe('third durable review', () => {
  for (const { name, check } of thirdReviewChecks) it(name, check);
});
