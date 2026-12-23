import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { preflight, temporaryFailure, type NightChecks } from '../src/cli/night-checks.js';
import { GitError } from '../src/git/git.js';
import { Unavailable } from '../src/durable/errors.js';
import { terminal } from './fixtures/cli-world.js';
import { targetInput, withDirectory } from './fixtures/repo.js';

function services() {
  return { run: vi.fn<NightChecks['run']>((command, args) => Promise.resolve(command === 'gh' && args[0] === 'api' ? 'true' : '1.2.3')),
    sonar: vi.fn<NightChecks['sonar']>(), model: vi.fn<NightChecks['model']>(),
    probe: vi.fn<NightChecks['probe']>(() => Promise.resolve({ level: 'ok', message: 'Tirion sign-in' })) };
}
it('recognizes an earlier transient Git diagnostic without changing ordinary error classification', () => {
  const error = new GitError('git push', 'connection reset\nthe command ended', 128);
  expect(error.message).not.toContain('connection reset');
  expect(temporaryFailure(error)).toBe(true);
  expect(temporaryFailure(new Error(error.message))).toBe(false);
  expect(temporaryFailure(new GitError('git push', 'permission denied\nthe command ended', 128))).toBe(false);
});

it.each(['tirion was not found in PATH', 'Stopped.', 'Stopped!', 'Stopped?'])('separates a preflight reason from its remedy: %s', async reason => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.run.mockImplementation((command, args) => {
      if (command === 'tirion') return Promise.reject(new Error(reason));
      return Promise.resolve(command === 'gh' && args[0] === 'api' ? 'true' : '1.2.3');
    });
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(false);
    const end = /[.!?]$/u.test(reason) ? '' : '.';
    expect(io.lines).toContain(`problem Tirion: ${reason}${end} Install Tirion or set TIRION_BIN.`);
  });
});

it.each(['404 project not found', '401 invalid token', '403 forbidden'])('refuses a new night after a definite SonarQube no: %s', async reason => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.sonar.mockRejectedValue(new Error(reason));
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(false);
    expect(io.lines.filter(line => line.startsWith('problem'))).toHaveLength(1);
    expect(io.lines.join('\n')).toContain('SonarQube project rehearsal');
    expect(io.lines.join('\n')).toContain('npx ripcord doctor');
    expect(standIns.run.mock.calls.filter(([command]) => command === 'tirion')).toEqual([['tirion', ['--version']]]);
  });
});
it.each([new Error('API rate limit exceeded (HTTP 403)'), new Error('EOF'), new Unavailable('away'), new Error('HTTP 503'), new Error('fetch failed'), new Error('ECONNREFUSED'), new DOMException('time limit', 'TimeoutError')])('leaves temporary failures to the night: %s', async error => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.sonar.mockRejectedValue(error);
    standIns.run.mockImplementation((command, args) => command === 'gh' ? Promise.reject(error) : Promise.resolve(args.join(' ')));
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(true);
    expect(io.lines.filter(line => line.startsWith('note'))).toHaveLength(3);
    expect(io.lines.join('\n')).not.toContain('problem');
  });
});
it.each([
  { env: { MAX_USD_BUDGET: '1' }, allowed: false, amount: '$10' },
  { env: { MAX_USD_BUDGET: '1', WORKERS: '1' }, allowed: false, amount: '$5' },
  { env: { MAX_USD_BUDGET: '10' }, allowed: true, amount: '' },
  { env: {}, allowed: true, amount: '' },
])('checks the cost of an inspector question before contacting services: $env', async ({ env, allowed, amount }) => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    expect(await preflight(cwd, env, io.output, standIns)).toBe(allowed);
    if (!allowed) {
      expect(standIns.run).not.toHaveBeenCalled();
      expect(io.lines.join(' ')).toContain('can cost $0.38. Use at least ' + amount + ', or fewer workers.');
      if (env.WORKERS !== '1') expect(io.lines.join(' ')).toContain('The limit of $1.00 is too small: each question to the crew gets $0.04');
    }
  });
});
it('prints each definite problem and its remedy without exposing a secret', async () => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.run.mockImplementation((command, args) => {
      if (command === 'tirion') return Promise.reject(new Error('ENOENT'));
      if (args[0] === 'api' && args[1] === 'user') return Promise.reject(new Error('not logged in: secret email@example.org'));
      return Promise.resolve('false');
    });
    standIns.sonar.mockRejectedValue(new Error('404'));
    expect(await preflight(cwd, { GH_TOKEN: 'secret' }, io.output, standIns)).toBe(false);
    expect(io.lines.filter(line => line.startsWith('problem'))).toHaveLength(4);
    expect(io.lines.join('\n')).not.toMatch(/secret|email@/u);
    for (const hint of ['TIRION_BIN', 'gh auth login', 'push permission', 'https://sonarcloud.io/projects/create']) expect(io.lines.join('\n')).toContain(hint);
  });
});
it.each(['problem', 'note'] as const)('treats a Tirion sign-in %s distinctly and makes the small model call', async level => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.probe.mockResolvedValue({ level, message: level === 'problem' ? 'Tirion is not signed in. Run tirion auth login, or name the variable of its key in TIRION_ENV_PASS.' : 'Tirion provider is unavailable; the night will wait for it.' });
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(level !== 'problem');
    expect(io.lines.join('\n')).toContain(level === 'problem' ? 'TIRION_ENV_PASS' : 'the night will wait for it');
    expect(standIns.model).toHaveBeenCalledTimes(2);
  });
});
it.each([new Error('401 Unauthorized'), new Error('HTTP 503')])('checks the model route as well as Tirion: %s', async error => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.model.mockRejectedValue(error);
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(error.message.includes('503'));
    expect(io.lines.join('\n')).toContain(error.message.includes('503') ? 'the night will wait for it' : 'OMEGA_MODEL');
  });
});
it.each([
  { reason: 'error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com', allowed: true },
  { reason: 'gh: Bad credentials (HTTP 401)', allowed: false },
])('distinguishes the real GitHub login response: $reason', async ({ reason, allowed }) => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.run.mockImplementation((command, args) => {
      if (command === 'gh' && args[1] === 'user') return Promise.reject(new Error(reason));
      return Promise.resolve(command === 'gh' ? 'true' : '1.2.3');
    });
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(allowed);
    expect(standIns.run).toHaveBeenCalledWith('gh', ['api', 'user', '--jq', '.login']);
    expect(standIns.run).not.toHaveBeenCalledWith('gh', ['auth', 'status']);
    expect(io.lines.join('\n')).toContain(`${allowed ? 'note' : 'problem'} GitHub login`);
  });
});
it.each(['HTTP 503', '401 Unauthorized'])('checks and names the inspector independently: %s', async reason => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.model.mockImplementation(config => config.omegaModel.endsWith('sol') ? Promise.reject(new Error(reason)) : Promise.resolve());
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(reason.includes('503'));
    expect(standIns.model.mock.calls.map(([config]) => config.omegaModel)).toEqual(['openai:gpt-6.1-terra', 'openai:gpt-6.1-sol']);
    expect(io.lines.join('\n')).toContain('Model gpt-6.1-sol (at most 16 output tokens)');
  });
});
it('refuses malformed targets and missing prices before starting a night', async () => {
  await withDirectory(async cwd => {
    const standIns = services(), io = terminal();
    expect(await preflight(cwd, {}, io.output, standIns)).toBe(false);
    expect(io.lines.join('\n')).toContain('TARGET_FILE');
    expect(standIns.sonar).not.toHaveBeenCalled();
    standIns.run.mockClear();
    expect(await preflight(cwd, { OMEGA_MODEL: 'openai:unpriced' }, io.output, standIns)).toBe(false);
    expect(io.lines.join('\n')).toContain('MODEL_PRICES');
    expect(standIns.run).not.toHaveBeenCalled();
  });
});
