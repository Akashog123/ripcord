import { loadConfig, type Config } from '../config.js';
import { Unavailable } from '../durable/errors.js';
import { budgetProblem } from './question-budget.js';
import { transient } from '../github/github.js';
import { GitError } from '../git/git.js';
import { priceTableFor } from '../model-prices.js';
import { createSonarClient } from '../sonar/client.js';
import { resolveSonarHost, sonarCloudHosts } from '../sonar/host.js';
import { loadTarget, type Target } from '../target/target.js';
import { program } from './program.js';
import { outputRedactor, terminalText, type Terminal } from './terminal.js';
import { tirionProbe, type ProbeResult } from './tirion-probe.js';

export interface NightChecks {
  run(command: string, args: readonly string[]): Promise<string>;
  sonar(config: Config, target: Target): Promise<void>;
  probe(config: Config): Promise<ProbeResult>;
  model(config: Config): Promise<void>;
}
export function nightChecks(cwd: string, env: NodeJS.ProcessEnv): NightChecks {
  return { run: (command, args) => program(command, args, cwd, env),
    model: async config => { const { modelProbe } = await import('./model-probe.js'); await modelProbe(config, cwd, env); },
    probe: config => tirionProbe(cwd, env, config),
    sonar: async (config, target) => {
      await createSonarClient({ project: target.sonarProject, hostUrl: resolveSonarHost(config.sonarHostUrl, target.sonarHost),
        ...(config.sonarToken ? { token: config.sonarToken } : {}) }).assertProject(AbortSignal.timeout(30_000));
    } };
}
export function checkReason(error: unknown, env: NodeJS.ProcessEnv): string {
  return terminalText(outputRedactor(env, true)(error instanceof Error ? error.message : String(error))).slice(0, 120);
}
export async function pushPermission(services: NightChecks, target: Target): Promise<void> {
  const answer = (await services.run('gh', ['api', `repos/${target.repo}`, '--jq', '.permissions.push'])).trim();
  if (answer === 'false') throw new Error('This account has no push permission');
  if (answer !== 'true') throw new Unavailable('GitHub did not confirm push permission');
}
export function temporaryFailure(error: unknown): boolean {
  if (error instanceof Unavailable) return true;
  if (error instanceof GitError) return transient(`${error.message}\n${error.stderr}`);
  const text = error instanceof Error ? error.message : String(error);
  return transient(text);
}
export function sonarNext(host: string, error: unknown): string {
  if (temporaryFailure(error)) return 'The service is unavailable; try npx ripcord doctor again later.';
  const text = error instanceof Error ? error.message : String(error);
  if (/not found|\b404\b/iu.test(text) && sonarCloudHosts.some(cloud => cloud === host)) {
    return `${host} does not know it. Import the repository at ${host}/projects/create, or set sonarHost in the target file when the project is in another region; then run npx ripcord doctor again.`;
  }
  return 'Check SONAR_TOKEN, SONAR_HOST_URL and sonarProject, then run npx ripcord doctor again.';
}
export async function preflight(cwd: string, env: NodeJS.ProcessEnv, terminal: Terminal, services = nightChecks(cwd, env)): Promise<boolean> {
  let config: Config;
  try {
    config = loadConfig(env, cwd);
    priceTableFor([config.omegaModel, config.omegaInspectorModel], config.priceTable);
  } catch (error) {
    terminal.write(`problem Prices and settings: ${checkReason(error, env)} Fix .env and MODEL_PRICES, then run npx ripcord start again.`);
    return false;
  }
  const budget = budgetProblem(config);
  if (budget) { terminal.write(budget); return false; }
  let problems = 0;
  async function check(name: string, next: string, action: () => unknown, remote = false): Promise<void> {
    try { await action(); }
    catch (error) {
      if (remote && temporaryFailure(error)) { terminal.write(`note ${name} is unavailable; the night will wait for it.`); return; }
      problems++;
      const reason = checkReason(error, env);
      terminal.write(`problem ${name}: ${reason}${/[.!?]$/u.test(reason) ? '' : '.'} ${next}`);
    }
  }
  let target: Target | undefined;
  await check('Target file', 'Fix TARGET_FILE and its JSON settings.', () => { target = loadTarget(config.targetFile); });
  await check('Tirion', 'Install Tirion or set TIRION_BIN.', () => services.run(config.tirionBin, ['--version']));
  await check('Tirion sign-in', 'Check TIRION_BIN and TIRION_ENV_PASS.', async () => {
    const result = await services.probe(config);
    if (result.level === 'problem') throw new Error(result.message);
    if (result.level === 'note') terminal.write(`note ${result.message}`);
  }, true);
  for (const model of [config.omegaModel, config.omegaInspectorModel]) {
    await check(`Model ${model.slice(model.indexOf(':') + 1)} (at most 16 output tokens)`, 'Check OMEGA_MODEL, OMEGA_INSPECTOR_MODEL, OMEGA_BASE_URL and the model key.',
      () => services.model({ ...config, omegaModel: model }), true);
  }
  await check('GitHub login', 'Run gh auth login.', () => services.run('gh', ['api', 'user', '--jq', '.login']), true);
  if (target) {
    const value = target;
    await check('GitHub push permission', 'Give this account push permission to the target repository.', () => pushPermission(services, value), true);
    try { await services.sonar(config, value); }
    catch (error) {
      if (temporaryFailure(error)) terminal.write('note SonarQube is unavailable; the night will wait for it.');
      else { problems++; terminal.write(`problem SonarQube project ${value.sonarProject}: ${sonarNext(resolveSonarHost(config.sonarHostUrl, value.sonarHost), error)} ${checkReason(error, env)}`); }
    }
  }
  return problems === 0;
}
