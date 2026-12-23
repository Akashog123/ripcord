import { it } from 'vitest';
import { morningChecks } from './fixtures/report-morning-checks.js';
import { checkCollectedSpend } from './fixtures/report-morning-spend.js';
import { followupChecks } from './fixtures/report-followup-checks.js';

for (const [name, check] of Object.entries({ ...morningChecks, ...followupChecks, collection: checkCollectedSpend })) it('morning report: ' + name, check);
