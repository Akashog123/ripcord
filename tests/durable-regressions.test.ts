import { describe, it } from 'vitest';
import { abortPhases, checkAbortDominates, checkAbortDuringBackoff, checkAttemptResults, checkCrashBackoff, checkForeignAbort, checkResumeBanner, errorKinds, resultStatuses, resumeCases } from './fixtures/durable-regressions.js';

describe('review regressions', () => {
  it('backs off for 1, 5, 15 and 30 seconds and logs the next try', checkCrashBackoff);
  it('aborts an in-progress retry sleep immediately', checkAbortDuringBackoff);
  it.each(abortPhases)('counts a foreign AbortError from %s as a crash', checkForeignAbort);
  it.each(resumeCases)('describes the real resume position: %s', checkResumeBanner);
  it.each(abortPhases.flatMap(phase => errorKinds.map(kind => [phase, kind] as const)))
    ('gives abort priority over %s throwing %s, preserving the attempt after reopen', checkAbortDominates);
  it.each(resultStatuses)('returns restart-stable results only from a verified attempt: %s', checkAttemptResults);
});
