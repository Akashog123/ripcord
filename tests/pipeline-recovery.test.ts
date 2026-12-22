import { it } from 'vitest';
import { lifecycleCases } from './fixtures/pipeline-lifecycle.js';
import { recoveryTirionCases } from './fixtures/pipeline-recovery-tirion.js';
import { recoveryDetailCases } from './fixtures/pipeline-recovery-details.js';
import { ordinaryOutage, outageTable, recoveryCases } from './fixtures/pipeline-recovery.js';

it.each(outageTable)('keeps the night nonempty after $minutes minutes of ordinary errors at $stage/$step', ordinaryOutage, 90_000);
for (const [name, check] of [...recoveryCases, ...recoveryDetailCases, ...recoveryTirionCases, ...lifecycleCases]) it(name, check, 90_000);
