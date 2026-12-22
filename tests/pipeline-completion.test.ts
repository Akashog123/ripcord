import { it } from 'vitest';
import { completionCases } from './fixtures/pipeline-completion.js';

for (const [name, check] of completionCases) it(name, check, 90_000);
