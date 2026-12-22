import { parseJson, type Json } from './json.js';

function serializeEvidence(evidence: unknown): string {
  try {
    const text: unknown = JSON.stringify(evidence);
    return typeof text === 'string' ? text : '"null"';
  } catch { return '"null"'; }
}

/** The work was looked at and is not good. This is final for the attempt. */
export class Verdict extends Error {
  readonly evidence: Json;
  constructor(evidence: unknown) {
    const normalized = parseJson(serializeEvidence(evidence));
    super(typeof normalized === 'string' ? normalized : JSON.stringify(normalized));
    this.name = 'Verdict';
    this.evidence = normalized;
  }
}

export class BudgetExceeded extends Error {
  constructor() {
    super('The budget for this night is used up');
    this.name = 'BudgetExceeded';
  }
}

export class CrewCallBudgetRefused extends Error {
  constructor() {
    super('the request to the crew costs more than the money set aside for one call');
    this.name = 'CrewCallBudgetRefused';
  }
}

/** A service was down. Nothing was learned about the work, so no attempt is spent. */
export class Unavailable extends Error {
  readonly retryAfterMs: number | undefined;
  constructor(message: string, retryAfterMs?: number) {
    super(message);
    this.name = 'Unavailable';
    this.retryAfterMs = retryAfterMs;
  }
}
