import { it } from 'vitest';
import { resilienceCases } from './fixtures/pipeline-resilience.js';

for (const [name, check] of resilienceCases) it(name, check, 90_000);
