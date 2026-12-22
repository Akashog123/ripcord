import { morningChecks } from './report-morning-checks.js';
import { checkCollectedSpend } from './report-morning-spend.js';
import { followupChecks } from './report-followup-checks.js';

let failed = 0;
for (const [name, check] of Object.entries({ ...morningChecks, ...followupChecks, collection: checkCollectedSpend })) {
  try {
    await check();
    console.log('PASS ' + name);
  } catch (error) {
    failed++;
    console.error('FAIL ' + name + ': ' + String(error));
  }
}
process.exitCode = failed > 0 ? 1 : 0;
