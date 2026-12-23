import { countText } from '../durable/count.js';
import { pullRequest } from '../changes/history.js';
import type { AttemptFacts, ItemFacts } from './tools.js';

export function commitLabel(commit: string, title: string): string {
  const pr = pullRequest(title);
  return pr === null ? /^#\d+\b/u.exec(title)?.[0] ?? commit.slice(0, 10) : `#${String(pr)}`;
}

export function fields(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const text = (value: unknown): string => typeof value === 'string' ? value : '';
function stableText(value: unknown): string {
  const parts = text(value).split(':');
  return parts.map((part, index) => /^\d+$/u.test(part) && parts[index - 1]?.includes('.') ? '#' : part).join(':');
}
function stableOutput(value: unknown): unknown {
  return typeof value === 'string' ? value.replaceAll(/\b\d+:\d+\b/gu, '<position>')
    .replaceAll(/:\d+\b/gu, ':<position>').replaceAll(/\(\d+(?:,\s*\d+)?\)/gu, '(<position>)') : value;
}
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if (value === null || typeof value !== 'object') return typeof value === 'string' ? stableText(value) : value;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !['line', 'evidence', 'traceId', 'durationMs'].includes(key))
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, entry]) => [key, stable(key === 'output' ? stableOutput(entry) : entry)]));
}
function problems(attempt: AttemptFacts): unknown {
  const evidence = fields(attempt.evidence);
  if (attempt.step === 'trace') {
    const trace = fields(evidence.trace);
    return { left: trace.leftHash ?? trace.left, untraceable: trace.untraceable, reason: evidence.reason };
  }
  if (attempt.step === 'tests') {
    const facts = fields(evidence.facts);
    return { problems: facts.problems ?? evidence.problems ?? evidence, added: facts.added ?? evidence.added };
  }
  if (attempt.step === 'suite') {
    const witness = fields(evidence.witness ?? evidence);
    return { damage: witness.damage, checks: witness.checks, verdict: witness.verdict };
  }
  if (attempt.step === 'inspect') return evidence.inspection ?? evidence;
  if (attempt.step === 'sonar') {
    const gate = fields(evidence.gate ?? evidence);
    const issues = list(gate.issues).map(issue => {
      const row = fields(issue);
      return { file: row.file, message: row.message, rule: row.rule, type: row.type, quality: row.quality };
    });
    return { issues, gate: gate.gate };
  }
  return evidence;
}
export function sameRefusal(attempts: readonly AttemptFacts[]): boolean {
  const last = attempts.at(-1); const before = attempts.at(-2);
  return Boolean(last && before && last.number === before.number + 1 && last.result === 'failed' && before.result === 'failed'
    && last.step === before.step && JSON.stringify(stable(problems(last))) === JSON.stringify(stable(problems(before))));
}
function place(value: unknown): string {
  const row = fields(value);
  return text(row.file) + (typeof row.line === 'number' ? ':' + String(row.line) : '');
}
function firstAndMore(rows: unknown[], render: (value: unknown) => string): string {
  const more = rows.length > 1 ? ' and ' + String(rows.length - 1) + ' more' : '';
  return rows.length ? ` (${render(rows[0])}${more})` : '';
}
function traceDescription(evidence: Record<string, unknown>): string | undefined {
  const trace = fields(evidence.trace);
  const left = list(trace.left);
  const count = typeof trace.leftCount === 'number' ? trace.leftCount : left.length;
  if (count) return `${countText(count, 'line of the change was', 'lines of the change were')} still there, first ${place(left[0])}`;
  const unknown = list(trace.untraceable);
  if (unknown.length) return `could not trace ${countText(unknown.length, 'file')}${firstAndMore(unknown, text)}`;
  return undefined;
}
function damagedChanges(damage: unknown[]): string {
  const groups = new Map<string, number>();
  for (const entry of damage) {
    const row = fields(entry);
    const origin = commitLabel(text(row.commit), text(row.title)) || (text(row.age) ? text(row.age) + ' work' : 'unknown origin');
    groups.set(origin, (groups.get(origin) ?? 0) + 1);
  }
  const first = fields(damage[0]);
  const test = text(fields(first.test).name) || text(first.key);
  const parts = [...groups].slice(0, 3).map(([origin, count], index) => index === 0
    ? `broke ${countText(count, 'test')} of ${origin}, ${JSON.stringify(test)}` : `${String(count)} of ${origin}`);
  if (groups.size > 3) parts.push(countText(groups.size - 3, 'more change'));
  return parts.length < 2 ? parts[0] ?? '' : parts.slice(0, -1).join(', ') + ' and ' + (parts.at(-1) ?? '');
}
function suiteDescription(evidence: Record<string, unknown>): string | undefined {
  const witness = fields(evidence.witness ?? evidence);
  const entries = list(witness.damage);
  const damage = entries.filter(row => fields(row).kind !== 'file' && Boolean(fields(row).test));
  if (witness.verdict !== 'unclear' && damage.length) return damagedChanges(damage);
  const files = [...new Set(entries.filter(row => fields(row).kind === 'file').map(row => text(fields(row).file)).filter(Boolean))];
  if (files.length) {
    const more = files.length > 1 ? ` (and ${String(files.length - 1)} more)` : '';
    return `the test file ${files[0] ?? ''} did not end as it does today${more}`;
  }
  if (witness.verdict === 'unclear') return 'could not get a clear test result';
  const checks = list(witness.checks);
  if (checks.length) return 'Failed checks: ' + checks.map(row => text(fields(row).name)).join(', ');
  return undefined;
}
export function refusalDescription(step: string, input: unknown): string | undefined {
  const evidence = fields(input);
  if (step === 'trace') return traceDescription(evidence);
  if (step === 'suite') return suiteDescription(evidence);
  if (step === 'tests') {
    const problems = list(fields(evidence.facts).problems ?? evidence.problems);
    if (problems.length) return 'had to edit a test line of later work' + firstAndMore(problems, value => /^.*?:\d+/u.exec(text(value))?.[0] ?? text(value));
  }
  if (step === 'inspect') {
    const inspection = fields(evidence.inspection);
    if (inspection.verdict === 'objection') return `met the inspector's objection${firstAndMore([inspection], place)}: ${text(inspection.failingCase)}`;
  }
  if (step === 'sonar') {
    const gate = fields(evidence.gate ?? evidence);
    const issues = list(gate.issues);
    return 'failed SonarQube' + firstAndMore(issues, row => `${place(row)}: ${text(fields(row).message)}`);
  }
  return undefined;
}
export function givenUp(facts: ItemFacts): string {
  const last = facts.attempts.at(-1);
  const description = last ? refusalDescription(last.step ?? '', last.evidence) : undefined;
  if (!description) return last?.why ? `We could not do it: ${last.why}` : 'We could not do it. The required checks did not all pass.';
  const subject = sameRefusal(facts.attempts) ? 'Each one ' : 'The last one ';
  const action = last?.step === 'trace' ? 'was refused because ' + description : description;
  const ending = last?.step === 'tests' ? ', which the crew may not do.' : '.';
  return `Given up after ${countText(facts.attempts.length, 'attempt')}. ${subject}${action}${ending}`;
}
