import { countText } from '../durable/count.js';
import { parsePublishedAdvisories, securityAdvisoryArgs } from '../github/github.js';
import { statfs } from 'node:fs/promises';
import { freemem, tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { ConfigError, loadConfig, type Config } from '../config.js';
import { priceTableFor } from '../model-prices.js';
import { resolveSonarHost } from '../sonar/host.js';
import { checkReason, nightChecks, pushPermission, sonarNext, temporaryFailure } from './night-checks.js';
import { duration, wrap } from './presentation.js';
import { loadTarget, type Target } from '../target/target.js';
import type { Terminal } from './terminal.js';
import { CommandError } from './terminal.js';
import { program } from './program.js';
import { modelProbe } from './model-probe.js';
import { tirionProbe, type ProbeResult } from './tirion-probe.js';

export interface DoctorServices {
  run(command: string, args: readonly string[]): Promise<string>;
  disk(path: string): Promise<number>;
  memory(): number;
  model(config: Config): Promise<void>;
  probe(config: Config): Promise<ProbeResult>;
  sonar(config: Config, target: Target): Promise<void>;
  platform: NodeJS.Platform;
  temporary: string;
  node: string;
}
async function availableDisk(path: string): Promise<number> {
  let directory = resolve(path);
  for (;;) {
    try {
      const disk = await statfs(directory, { bigint: true });
      return Number(disk.bavail * disk.bsize);
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT' || dirname(directory) === directory) throw error;
      directory = dirname(directory);
    }
  }
}
export function doctorServices(cwd: string, env: NodeJS.ProcessEnv): DoctorServices {
  return { run: (command, args) => program(command, args, cwd, env),
    disk: availableDisk,
    probe: config => tirionProbe(cwd, env, config),
    memory: freemem, model: config => modelProbe(config, cwd, env), platform: process.platform, temporary: tmpdir(), node: process.versions.node,
    sonar: (config, target) => nightChecks(cwd, env).sonar(config, target) };
}
function supportedNode(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  return major > 22 || major === 22 && minor >= 18;
}
async function fork(services: DoctorServices, target: Target): Promise<void> {
  const repo = z.object({ isFork: z.boolean(), owner: z.object({ login: z.string() }) }).parse(JSON.parse(await services.run('gh', ['repo', 'view', target.repo, '--json', 'isFork,owner'])));
  if (repo.isFork) return;
  const account = (await services.run('gh', ['api', 'user', '--jq', '.login'])).trim();
  if (!account || account.toLowerCase() !== repo.owner.login.toLowerCase()) throw new Error('Repository is not a fork or owned by this account');
}
export function doctorLine(terminal: Terminal, level: string, name: string, detail = ''): void {
  const prefix = `  ${level.padEnd(9)}`;
  const title = wrap(name, 88, prefix);
  for (const line of title) terminal.write(line);
  for (const line of wrap(detail, 88, '           ')) terminal.write(line);
}
export async function doctor(cwd: string, env: NodeJS.ProcessEnv, terminal: Terminal, services = doctorServices(cwd, env)): Promise<number> {
  let config: Config;
  try { config = loadConfig(env, cwd); }
  catch (error) {
    if (error instanceof ConfigError) throw new CommandError(`Invalid settings: ${error.variables.join(', ')}; fix .env and run npx ripcord doctor again.`, 2);
    throw error;
  }
  try { priceTableFor([config.omegaModel, config.omegaInspectorModel], config.priceTable); }
  catch (error) { throw new CommandError(error instanceof Error ? error.message : 'Set MODEL_PRICES for both configured models.'); }
  let problems = 0, notes = 0;
  terminal.write('Checking this computer for a night');
  terminal.write('');
  async function check(name: string, next: string, action: () => unknown): Promise<void> {
    try {
      const result: unknown = await action();
      if (result === false) return;
      const value = typeof result === 'string' ? ` ${result.trim().split(/\r?\n/u)[0]?.replace(/^(?:git version|tirion)\s+v?/iu, '') ?? ''}` : '';
      doctorLine(terminal, 'ok', name + value);
    } catch (error) {
      problems++;
      doctorLine(terminal, 'problem', name, temporaryFailure(error)
        ? `The service is unavailable; try npx ripcord doctor again later. ${checkReason(error, env)}`
        : `${next} ${checkReason(error, env)}`);
    }
  }
  await check(`Node ${services.node}`, 'Install Node 22.18 or later.', () => { if (!supportedNode(services.node)) throw new Error('Old Node'); });
  await check('Git', 'Install Git and put it on PATH.', () => services.run('git', ['--version']));
  await check('GitHub authentication', 'run gh auth login.', () => services.run('gh', ['api', 'user', '--jq', '.login']));
  await check('Tirion', 'Install Tirion and set TIRION_BIN.', async () => {
    const version = (await services.run(config.tirionBin, ['--version'])).trim();
    if (!version) throw new Error('Version missing');
    return version;
  });
  await check('Tirion sign-in', 'Check TIRION_BIN and TIRION_ENV_PASS.', async () => {
    const result = await services.probe(config);
    if (result.level === 'problem') throw new Error(result.message);
    if (result.level === 'note') { notes++; doctorLine(terminal, 'note', result.message); return false; }
  });
  for (const model of [config.omegaModel, config.omegaInspectorModel]) {
    await check(`Model ${model.slice(model.indexOf(':') + 1)} (at most 16 output tokens)`, 'check OMEGA_MODEL, OMEGA_INSPECTOR_MODEL, OMEGA_BASE_URL and the model key.',
      () => services.model({ ...config, omegaModel: model }));
  }
  let target: Target | undefined;
  await check('Target file', 'fix TARGET_FILE and its JSON settings.', () => { target = loadTarget(config.targetFile); });
  if (target) {
    const value = target;
    const advisoryRepo = value.advisoriesFrom ?? value.repo;
    await check(`Security advisories of ${advisoryRepo}`, 'Set advisoriesFrom in the target file to a repository you can read.', async () => {
      const advisories = parsePublishedAdvisories(await services.run('gh', securityAdvisoryArgs(advisoryRepo)));
      return countText(advisories.length, 'published advisory', 'published advisories');
    });
    try { await services.sonar(config, value); doctorLine(terminal, 'ok', `SonarQube project ${value.sonarProject}`); }
    catch (error) { problems++; doctorLine(terminal, 'problem', `SonarQube project ${value.sonarProject}`, `${sonarNext(resolveSonarHost(config.sonarHostUrl, value.sonarHost), error)} ${checkReason(error, env)}`); }
    await check('Fork access and ownership', 'Set repo to a reachable fork or a repository you own.', () => fork(services, value));
    await check('GitHub push permission', 'Give this account push permission to the target repository.', () => pushPermission(services, value));
  }
  await resources(config, services, check, terminal);
  terminal.write('');
  const pronoun = problems === 1 ? 'it' : 'them';
  const summary = `${countText(problems, 'problem')}. Solve ${pronoun} before npx ripcord start.`;
  const ready = notes ? 'Ready for npx ripcord start, apart from the notes above.' : 'Ready for npx ripcord start.';
  terminal.write(problems ? summary : ready);
  return problems ? 1 : 0;
}

type Check = (name: string, next: string, action: () => unknown) => Promise<void>;
export function mainsSleepSeconds(text: string): number | null {
  const value = [...text.matchAll(/\b0x([a-f\d]{8})\b/giu)].at(-2)?.[1];
  return value === undefined ? null : Number.parseInt(value, 16);
}
async function sleepSetting(services: DoctorServices, terminal: Terminal): Promise<void> {
  if (services.platform !== 'win32') { doctorLine(terminal, 'note', 'Sleep setting not read. Check that the computer stays awake overnight.'); return; }
  await powerSetting(services, terminal, 'STANDBYIDLE', 'sleep', 'sleeps', 'standby');
  await powerSetting(services, terminal, 'HIBERNATEIDLE', 'hibernate', 'hibernates', 'hibernate');
}
async function powerSetting(services: DoctorServices, terminal: Terminal, setting: string, noun: string, verb: string, command: string): Promise<void> {
  try {
    const seconds = mainsSleepSeconds(await services.run('powercfg', ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', setting]));
    if (seconds === null) throw new Error('Power setting time missing');
    if (seconds === 0) doctorLine(terminal, 'ok', `This computer does not ${noun} on mains power.`);
    else doctorLine(terminal, 'note', `This computer ${verb} after ${duration(seconds * 1000)} on mains power.`, `For the night: powercfg /change ${command}-timeout-ac 0`);
  } catch { doctorLine(terminal, 'note', `The ${noun} time on mains power could not be read.`, 'Check the sleep settings before the night; nothing was changed.'); }
}
async function resource(name: string, needed: number, read: () => number | Promise<number>, next: string, check: Check): Promise<void> {
  let bytes: number;
  try {
    bytes = await read();
    if (!Number.isFinite(bytes) || bytes < 0) throw new Error('The available amount could not be read');
  } catch (error) { await check(`${name}: not known, a night needs ${String(needed)} GB`, next, () => { throw error; }); return; }
  const amount = (bytes / 1_000_000_000).toFixed(1).replace(/\.0$/u, '');
  const nameWithAmount = `${name}: ${amount} GB${name === 'Free memory' ? '' : ' free'}, a night needs ${String(needed)} GB`;
  await check(nameWithAmount, next, () => { if (bytes < needed * 1_000_000_000) throw new Error('Not enough available'); });
}
async function resources(config: Config, services: DoctorServices, check: Check, terminal: Terminal): Promise<void> {
  await resource('Workspace disk', 20, () => services.disk(config.targetRepoPath), 'free space on the workspace drive.', check);
  await resource('Temporary disk', 5, () => services.disk(services.temporary), services.platform === 'win32'
    ? 'set TEMP and TMP to a folder on a drive with room.' : 'set TMPDIR to a folder on a drive with room.', check);
  await resource('Free memory', 4, () => services.memory(), 'close other programs or add memory.', check);
  await sleepSetting(services, terminal);
}
