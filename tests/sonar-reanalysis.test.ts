import { it } from 'vitest';
import { reanalysisCases } from './fixtures/sonar-reanalysis-cases.js';
import { reanalysisBoundaryCases } from './fixtures/sonar-reanalysis-boundaries.js';

for (const [name, check] of [...reanalysisCases, ...reanalysisBoundaryCases]) it(name, check, 90_000);
