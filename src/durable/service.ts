export type Service = 'Models' | 'GitHub' | 'SonarQube';

const steps: Readonly<Record<string, Service>> = {
  plan: 'Models', rewrite: 'Models', inspect: 'Models', tests: 'Models', rank: 'Models', ranking: 'Models', headline: 'Models',
  publish: 'GitHub', pull: 'GitHub', poll: 'GitHub', fetch: 'GitHub', list: 'GitHub', close: 'GitHub',
  sonar: 'SonarQube', gate: 'SonarQube',
};
export function serviceOf(step: string, reason: string): Service | null {
  if (/reserv(?:ed|ation)|budget|money|(?:folder|worktree|directory).*busy|busy.*(?:folder|worktree|directory)|disposable folder/iu.test(reason)) return null;
  if (/sonar/iu.test(reason)) return 'SonarQube';
  if (/\bgh\b|github/iu.test(reason)) return 'GitHub';
  if (/model|crew|tirion/iu.test(reason)) return 'Models';
  return steps[step] ?? null;
}
