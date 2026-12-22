import { countText } from '../durable/count.js';

type Fields = Record<string, unknown>;
function fields(value: unknown): Fields {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : {};
}
export function duration(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${whole >= 60 ? String(Math.floor(whole / 60)) + ' min ' : ''}${String(whole % 60)} s`;
}
const actions: Readonly<Record<string, string>> = {
  revert: 'Git tried the rollback', witness: 'the tests checked Git’s rollback', plan: 'wrote the brief',
  rewrite: 'wrote the rollback', tests: 'took back the change’s test edits', trace: 'checked the remaining lines',
  suite: 'ran the witness and full suite', inspect: 'checked for losses', publish: 'published the pull request', sonar: 'checked the rollback',
};
export { stepWords } from '../durable/log-word.js';
function numberDetail(result: Fields, key: string, singular: string, plural = singular + 's'): string[] {
  return typeof result[key] === 'number' ? [countText(result[key], singular, plural)] : [];
}
function rewriteDetails(result: Fields): string[] {
  return [...(typeof result.kind === 'string' && result.kind !== 'finished' ? ['Tirion ended as ' + result.kind] : []), ...numberDetail(result, 'files', 'file'), ...numberDetail(result, 'toolCalls', 'tool call'),
    ...(typeof result.sessionId === 'string' ? ['session ' + result.sessionId] : [])];
}
function traceDetails(result: Fields): string[] {
  const detail = ['left', 'dropped', 'untraceable'].flatMap(key => Array.isArray(result[key]) ? [`${String(result[key].length)} ${key}`] : []);
  if (typeof result.sameAsGit === 'boolean') detail.push(result.sameAsGit ? 'identical to Git’s undo' : 'different from Git’s undo');
  return detail;
}
function witnessDetails(result: Fields): string[] {
  const suite = fields(result.suite);
  return [...numberDetail(result, 'noticedCount', 'test notices the undo', 'tests notice the undo'), ...numberDetail(suite, 'passed', 'passed', 'passed'),
    ...numberDetail(suite, 'failed', 'failed', 'failed'), ...numberDetail(suite, 'files', 'file')];
}
function inspectionDetails(result: Fields): string[] {
  if (typeof result.sawWholeDiff !== 'boolean') return [];
  return [result.sawWholeDiff ? 'saw the whole diff' : 'did not see the whole diff'];
}
function sonarDetails(result: Fields): string[] {
  const gate = fields(result.gate);
  return typeof gate.status === 'string' ? ['quality gate ' + gate.status] : [];
}
function details(step: string, result: Fields): string[] {
  if (step === 'rewrite') return rewriteDetails(result);
  if (step === 'trace') return traceDetails(result);
  if (step === 'suite' || step === 'witness') return witnessDetails(result);
  if (step === 'publish') return typeof result.url === 'string' ? [result.url] : [];
  if (step === 'inspect') return inspectionDetails(result);
  if (step === 'sonar') return sonarDetails(result);
  if (step === 'plan') return Array.isArray(result.files) ? [countText(result.files.length, 'file')] : [];
  return [];
}
const verdictWords: Readonly<Record<string, string>> = { exact: 'the same tests as expected', silent: 'no test notices the undo', tangled: 'other tests fail too' };
export function stepResultText(step: string, value: unknown): string {
  const result = fields(value);
  const states = ['state', 'verdict', 'reason'].flatMap(key => typeof result[key] === 'string' ? [verdictWords[result[key]] ?? result[key].replaceAll('_', ' ')] : []);
  return [...states, ...details(step, result)].join(', ');
}
export function stepAction(step: string): string { return actions[step] ?? `${step} finished`; }
export function suiteFailure(evidence: unknown, seconds: number): string | undefined {
  const result = fields(fields(evidence).witness);
  if (!result.suite || result.verdict === 'unclear') return undefined;
  const checks = Array.isArray(result.checks) ? result.checks.map(check => fields(check).name).filter(name => typeof name === 'string') : [];
  const surprise = Array.isArray(result.damage) ? result.damage : [];
  const first = fields(surprise[0]);
  const test = fields(first.test);
  const key = typeof first.key === 'string' ? first.key : 'unknown test';
  const label = typeof test.name === 'string' ? test.name : key;
  const name = typeof first.file === 'string' ? `: ${first.file}: ${label}` : '';
  const tests = surprise.length ? ` and ${countText(surprise.length, 'other test fails', 'other tests fail')}${name}` : '';
  return `the suite ran in ${duration(seconds)}${tests}.${checks.length ? ' Failed checks: ' + checks.join(', ') + '.' : ''}`;
}
