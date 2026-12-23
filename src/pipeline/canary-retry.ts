import { BudgetExceeded } from '../durable/index.js';
import { checkCanary } from './canary.js';
import { changeItems } from './survey.js';
import { emit, type Night } from './shift-state.js';

export const waitingForCanary = 'SonarQube has not checked the canary';
export function retryCanary(night: Night): void {
  if (!night.surveyed || night.canary !== 'unknown' || night.canaryTask || night.signal.aborted) return;
  const now = night.tools.clock.now().getTime();
  night.canaryDue ??= now + 300_000;
  if (now < night.canaryDue) return;
  night.canaryDue = now + 600_000;
  night.canaryTask = checkCanary(night.tools, night.shift, night.base, night.signal).then(result => {
    night.canary = result;
    if (result === 'unknown') return;
    for (const item of changeItems(night.tools, night.shift.id, true)) {
      if (item.reason === waitingForCanary) night.tools.durable.ledger.postpone(item.key, night.tools.clock.now(), waitingForCanary);
    }
  }).catch((error: unknown) => {
    if (night.signal.aborted) return;
    if (error instanceof BudgetExceeded) night.stopped = 'budget';
    else emit(night, 'canary-unavailable', `Canary check will be tried again: ${error instanceof Error ? error.message : String(error)}`, 'WARN');
  }).finally(() => { delete night.canaryTask; });
}
