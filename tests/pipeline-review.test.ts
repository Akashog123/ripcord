import { it } from 'vitest';
import { reviewCases } from './fixtures/pipeline-review.js';

for (const [name, check] of reviewCases) it(name, check, 90_000);
