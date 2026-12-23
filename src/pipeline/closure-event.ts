import type { EventInput } from '../durable/ledger.js';
import { outcomeWord } from './log.js';
import type { OutcomeDecision } from './outcome.js';
import { outcomeLine, type TaskChange } from './texts.js';

export function closureEvent(change: TaskChange, decision: OutcomeDecision, drill: boolean, pullUrl?: string): Pick<EventInput, 'level' | 'message' | 'data'> {
  return { level: 'INFO', data: { word: outcomeWord(decision.outcome) },
    message: outcomeLine(change, decision, drill) + (decision.outcome === 'ready' && pullUrl ? ' ' + pullUrl : '') };
}
