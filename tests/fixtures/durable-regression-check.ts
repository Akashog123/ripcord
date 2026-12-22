import { abortPhases, checkAbortDominates, checkAbortDuringBackoff, checkAttemptResults, checkCrashBackoff, checkForeignAbort, checkResumeBanner, errorKinds, resultStatuses, resumeCases } from './durable-regressions.js';

await checkCrashBackoff();
await checkAbortDuringBackoff();
for (const phase of abortPhases) await checkForeignAbort(phase);
for (const kind of resumeCases) await checkResumeBanner(kind);
for (const phase of abortPhases) {
  for (const kind of errorKinds) await checkAbortDominates(phase, kind);
}
for (const status of resultStatuses) await checkAttemptResults(status);
process.stdout.write('Passed abort-priority and restart-stable attempt-results regressions.\n');
