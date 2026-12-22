import { Unavailable } from '../durable/errors.js';
import type { Baseline } from '../rehearse/baseline.js';
import { runChecks, type CheckOptions } from '../rehearse/checks.js';
import { testKey } from '../rehearse/events.js';
import { runSuite } from '../rehearse/suite.js';

export async function refreshMergeBaseline(baseline: Baseline, options: CheckOptions): Promise<Baseline> {
  const files = [...new Set(baseline.knownRed.map(test => test.file))];
  const suite = files.length ? await runSuite({ folder: options.folder, target: options.target, files, baseline }) : { files: [] };
  if (suite.files.some(file => file.state !== 'complete') || suite.files.length !== files.length) {
    throw new Unavailable('Known failures on the new main could not be checked');
  }
  const passing = new Map(suite.files.map(file => [file.file, new Map(file.tests.filter(test => test.status === 'pass').map(test => [testKey(test), test]))]));
  const fixed = baseline.knownRed.filter(test => passing.get(test.file)?.has(test.key));
  const identities = new Set(fixed.map(test => JSON.stringify([test.file, test.key])));
  const checks = baseline.redChecks.length ? await runChecks({ ...options, baselineChecks: baseline.checks,
    target: { ...options.target, checks: options.target.checks.filter(check => baseline.redChecks.includes(check.name)) } }) : [];
  const fixedChecks = new Map(checks.filter(check => check.passed).map(check => [check.name, check]));
  return { ...baseline,
    files: baseline.files.map(file => ({ ...file, tests: file.tests.map(test => identities.has(JSON.stringify([file.file, testKey(test)]))
      ? passing.get(file.file)?.get(testKey(test)) ?? test : test) })),
    knownRed: baseline.knownRed.filter(test => !identities.has(JSON.stringify([test.file, test.key]))),
    checks: baseline.checks.map(check => fixedChecks.get(check.name) ?? check),
    redChecks: baseline.redChecks.filter(name => !fixedChecks.has(name)),
  };
}
