import { Unavailable } from '../durable/index.js';
import type { Tools } from './tools.js';

export const surveyPauses = [30_000, 60_000, 120_000, 300_000];
export function outagePause(failures: number): number { return surveyPauses[Math.min(failures, surveyPauses.length - 1)] ?? 300_000; }
export async function retrySurvey<T>(tools: Tools, plannedEnd: string, signal: AbortSignal,
  operation: () => Promise<T>, warning: (message: string) => void): Promise<T | undefined> {
  let failures = 0;
  for (;;) {
    signal.throwIfAborted();
    try { return await operation(); }
    catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof Unavailable)) throw error;
      const left = Date.parse(plannedEnd) - tools.clock.now().getTime();
      if (left <= 0) { warning(`Survey is still unavailable: ${error.message}. Waiting until the planned end.`); return undefined; }
      const pause = Math.min(outagePause(failures++), left);
      warning(`Survey is unavailable: ${error.message}. Trying again in ${String(pause / 1000)} s.`);
      await tools.clock.sleep(pause, signal);
      signal.throwIfAborted();
      if (tools.clock.now().getTime() >= Date.parse(plannedEnd)) {
        warning(`The planned end was reached before the survey recovered: ${error.message}.`);
        return undefined;
      }
    }
  }
}
