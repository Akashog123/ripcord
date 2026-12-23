import { sleep, Unavailable } from '../durable/index.js';
import { outagePause } from '../pipeline/survey-retry.js';
import type { Clock } from '../pipeline/tools.js';
import { CommandError } from './terminal.js';

export class OpeningDeadline extends CommandError {
  constructor() { super('GitHub was not reachable until the planned end.', 1); }
}

const defaultClock: Clock = { now: () => new Date(), sleep };

export async function waitForTools<T>(open: () => Promise<T>, signal: AbortSignal, warning: (message: string) => void,
  plannedEnd: number, clock: Clock = defaultClock): Promise<T> {
  let failures = 0;
  for (;;) {
    signal.throwIfAborted();
    if (failures > 0 && clock.now().getTime() >= plannedEnd) throw new OpeningDeadline();
    try { return await open(); }
    catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof Unavailable)) throw error;
      const left = plannedEnd - clock.now().getTime();
      if (left <= 0) throw new OpeningDeadline();
      const pause = Math.min(outagePause(failures++), left);
      warning(`Opening the tools is unavailable: ${error.message}. Trying again in ${String(pause / 1000)} s.`);
      try { await clock.sleep(pause, signal); }
      catch (error) { signal.throwIfAborted(); throw error; }
    }
  }
}
