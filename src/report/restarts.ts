import { stepNames } from '../cli/presentation.js';
import { changeName, isChangeItem, knownChanges } from './names.js';
import { joinText, line, type Text } from './presentation.js';
import { reportTime } from './time.js';
import type { ReportFacts } from './types.js';

type Restart = ReportFacts['restarts'][number];
function interruptedStep(f: ReportFacts, entry: Restart['interrupted'][number]): Text {
  const step = entry.step === null ? 'an unrecorded step' : stepNames[entry.step] ?? entry.step;
  const name = entry.item?.split('/').at(-1) ?? '';
  const change = knownChanges(f).find(change => change.name === name);
  if (change) return line`${changeName(change)} (${step})`;
  return isChangeItem(entry.item) ? line`${name} (${step})` : line`${step}`;
}
export function restartContext(f: ReportFacts, event: Restart): Text {
  const entries = event.interrupted.toReversed().slice(0, 3).map(entry => interruptedStep(f, entry));
  if (event.interrupted.length > 3) entries.push(line`${event.interrupted.length - 3} more`);
  const last = entries.at(-1);
  const list = entries.length < 2 ? joinText(entries) : line`${joinText(entries.slice(0, -1), ', ')} and ${last ?? ''}`;
  const where = entries.length === 0 ? line`between two steps` : line`in the middle of ${list}`;
  return line`${reportTime(event.at, f.utcOffsetMinutes)}, ${event.stoppedByHand ? 'stopped by hand, ' : ''}${where}`;
}
