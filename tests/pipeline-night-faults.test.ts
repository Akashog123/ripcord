import { it } from 'vitest';
import { nightFaultCases } from './fixtures/pipeline-night-faults.js';

for (const [name, check] of nightFaultCases) it(name, check, 90_000);
