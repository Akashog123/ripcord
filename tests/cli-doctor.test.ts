import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { doctor, mainsSleepSeconds, type DoctorServices } from '../src/cli/doctor.js';
import { checkReason } from '../src/cli/night-checks.js';
import { loadConfig } from '../src/config.js';
import { defaultModelPrices, parseModelPrices, priceTableFor } from '../src/model-prices.js';
import { terminal } from './fixtures/cli-world.js';
import { advisory } from './fixtures/advisories.js';
import { targetInput, withDirectory } from './fixtures/repo.js';
function services() {
  return { run: vi.fn<DoctorServices['run']>((command, args) => {
    if (command === 'gh' && args[0] === 'repo') return Promise.resolve(JSON.stringify({ isFork: true, owner: { login: 'test' } }));
    if (command === 'gh' && args[1]?.startsWith('repos/') && args[1].includes('/security-advisories')) return Promise.resolve('');
    if (command === 'gh' && args[0] === 'api') return Promise.resolve('true');
    if (command === 'powercfg') return Promise.resolve('Valeur secteur : 0x00000708\nValeur batterie : 0x00000384');
    return Promise.resolve('1.2.3');
  }), disk: vi.fn<DoctorServices['disk']>(() => Promise.resolve(50_000_000_000)), memory: () => 8_000_000_000,
  probe: vi.fn<DoctorServices['probe']>(() => Promise.resolve({ level: 'ok', message: 'Tirion sign-in' })),
  model: vi.fn<DoctorServices['model']>(), sonar: vi.fn<DoctorServices['sonar']>(), platform: 'win32' as const,
  temporary: 'temporary-drive', node: '22.18.0' };
}
it('checks tools and a tiny Tirion sign-in probe without changing sleep settings', async () => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const io = terminal(), standIns = services();
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(0);
    expect(standIns.run).toHaveBeenCalledWith('tirion', ['--version']);
    expect(standIns.run).toHaveBeenCalledWith('powercfg', ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', 'STANDBYIDLE']);
    expect(standIns.model.mock.calls.map(([config]) => config.omegaModel)).toEqual(['openai:gpt-6.1-terra', 'openai:gpt-6.1-sol']);
    expect(io.lines).toContain('  ok       Model gpt-6.1-terra (at most 16 output tokens)');
    expect(io.lines).toContain('  ok       Model gpt-6.1-sol (at most 16 output tokens)');
    expect(standIns.run).toHaveBeenCalledWith('gh', ['api', 'user', '--jq', '.login']);
    expect(standIns.probe).toHaveBeenCalledOnce();
    expect(standIns.sonar).toHaveBeenCalledOnce();
    expect(io.lines[0]).toBe('Checking this computer for a night');
    expect(io.lines.every(line => line.length < 90)).toBe(true);
    expect(io.lines).toContain('  ok       Node 22.18.0');
    expect(io.lines).toContain('  ok       Tirion 1.2.3');
    expect(io.lines.filter(line => line.includes('Tirion sign-in'))).toEqual(['  ok       Tirion sign-in']);
    expect(io.lines.join('\n')).toContain('sleeps after 30 min on mains power');
    expect(io.lines.join('\n')).toContain('powercfg /change standby-timeout-ac 0');
    expect(io.lines.at(-1)).toBe('Ready for npx ripcord start.');
    expect(standIns.run.mock.calls.filter(([command]) => command === 'tirion')).toHaveLength(1);
  });
});
it.each([false, true])('checks published advisories at the configured source, override=%s', async override => {
  await withDirectory(async cwd => {
    const repo = override ? 'upstream/project' : targetInput.repo;
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify({ ...targetInput, ...(override ? { advisoriesFrom: repo } : {}) }));
    const standIns = services(), io = terminal(), run = standIns.run.getMockImplementation();
    if (!run) throw new Error('Missing mock implementation');
    standIns.run.mockImplementation((command, args) => args[1]?.includes('/security-advisories')
      ? Promise.resolve([advisory(), advisory(2), advisory(3, { withdrawn_at: '2030-01-02T00:00:00Z' })].map(entry => JSON.stringify(entry)).join('\n'))
      : run(command, args));
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(0);
    expect(io.lines.join('\n')).toContain(`Security advisories of ${repo} 2 published advisories`);
    expect(standIns.run.mock.calls.filter(([, args]) => args[1]?.includes('/security-advisories'))).toEqual([
      ['gh', ['api', `repos/${repo}/security-advisories?state=published&per_page=100`, '--paginate', '--jq',
        '.[] | {ghsa_id, cve_id, summary, description: ((.description // "")[0:6000]), published_at, withdrawn_at} | @json']],
    ]);
  });
});

it.each(['denied', '{"unexpected":true}'])('reports unreadable advisories instead of zero: %s', async failure => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal(), run = standIns.run.getMockImplementation();
    if (!run) throw new Error('Missing mock implementation');
    standIns.run.mockImplementation((command, args) => {
      if (!args[1]?.includes('/security-advisories')) return run(command, args);
      if (failure === 'denied') return Promise.reject(new Error('HTTP 404'));
      return Promise.resolve(failure);
    });
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(1);
    expect(io.lines.join('\n')).toContain(`problem  Security advisories of ${targetInput.repo}`);
    expect(io.lines.join(' ').replace(/\s+/gu, ' ')).toContain('Set advisoriesFrom in the target file to a repository you can read.');
    expect(io.lines.join(' ')).not.toContain('0 published advisories');
  });
});

it.each(['problem', 'note'] as const)('reports a Tirion sign-in %s instead of an unconditional ready', async level => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.probe.mockResolvedValue({ level, message: level === 'problem' ? 'Tirion is not signed in. Run tirion auth login, or name the variable of its key in TIRION_ENV_PASS.' : 'Tirion sign-in was not checked' });
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(level === 'problem' ? 1 : 0);
    expect(io.lines.at(-1)).toBe(level === 'problem' ? '1 problem. Solve it before npx ripcord start.' : 'Ready for npx ripcord start, apart from the notes above.');
    expect(io.lines.join('\n')).toContain(level === 'problem' ? 'TIRION_ENV_PASS' : 'Tirion sign-in was not checked');
  });
});
it.each(['API rate limit exceeded (HTTP 403)', 'EOF'])('reports a temporary GitHub failure without recommending login: %s', async reason => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.run.mockImplementation((command, args) => {
      if (command === 'gh') return Promise.reject(new Error(reason));
      return Promise.resolve(args[0] === '/query' ? '0x00000000 0x00000000' : '1.2.3');
    });
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(1);
    expect(io.lines.join(' ')).toContain('unavailable');
    expect(io.lines.join(' ')).not.toContain('gh auth login');
  });
});
it('does not say Ready when only the inspector model fails', async () => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    standIns.model.mockImplementation(config => config.omegaModel.endsWith('sol') ? Promise.reject(new Error('HTTP 503')) : Promise.resolve());
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(1);
    expect(io.lines.join('\n')).toContain('problem  Model gpt-6.1-sol (at most 16 output tokens)');
    expect(io.lines.at(-1)).toBe('1 problem. Solve it before npx ripcord start.');
  });
});
it('reports low disk and memory, old Node and failed services with next steps', async () => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = { ...services(), node: '22.17.0', memory: () => 0 };
    standIns.disk.mockResolvedValue(1);
    standIns.model.mockRejectedValue(new Error('SECRET email@example.org'));
    const io = terminal();
    expect(await doctor(cwd, { OMEGA_API_KEY: 'SECRET' }, io.output, standIns)).toBe(1);
    const text = io.lines.join('\n');
    expect(text).toContain('set TEMP and TMP');
    expect(text).toContain('problem  Free memory');
    expect(text).not.toMatch(/SECRET|email@/u);
  });
});
it('keeps a failed check reason redacted, single-line and at most 120 characters', async () => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal();
    const error = new Error(`secret-key name@host.tld @fastify/error\n${'x'.repeat(200)}`);
    standIns.model.mockRejectedValue(error);
    expect(await doctor(cwd, { OMEGA_API_KEY: 'secret-key' }, io.output, standIns)).toBe(1);
    const detail = checkReason(error, { OMEGA_API_KEY: 'secret-key' });
    expect(io.lines.join('\n')).toContain('problem  Model');
    expect(io.lines.join('\n')).toContain('OMEGA_INSPECTOR_MODEL');
    expect(io.lines.every(line => line.length < 90)).toBe(true);
    expect(io.lines.join('\n')).not.toMatch(/secret-key|name@/u);
    expect(detail).toHaveLength(120);
    expect(detail).toContain('[redacted] [email] @fastify/error\\u000a');
    expect(detail).not.toMatch(/secret-key|name@|\n/u);
  });
});
it.each([2.9, 8])('shows measured memory and disk for a machine with %s GB of memory', async memory => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = { ...services(), memory: () => memory * 1_000_000_000 }, io = terminal();
    standIns.disk.mockResolvedValue(81_000_000_000);
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(memory < 4 ? 1 : 0);
    const text = io.lines.join('\n');
    expect(text).toContain(`Free memory: ${String(memory)} GB, a night needs 4 GB`);
    expect(text).toContain('Workspace disk: 81 GB free, a night needs 20 GB');
    expect(text).toContain('Temporary disk: 81 GB free, a night needs 5 GB');
  });
});
it('names invalid settings in a plain command error before running a probe', async () => {
  const standIns = services();
  await expect(doctor('.', { WORKERS: '99' }, terminal().output, standIns)).rejects.toMatchObject({
    exitCode: 2, message: 'Invalid settings: WORKERS; fix .env and run npx ripcord doctor again.' });
  expect(standIns.probe).not.toHaveBeenCalled();
  expect(standIns.model).not.toHaveBeenCalled();
});
it('stops before a call when a configured model has no price', async () => {
  const standIns = services();
  await expect(doctor('.', { OMEGA_MODEL: 'openai:unpriced' }, terminal().output, standIns)).rejects.toThrow('No price for openai:unpriced; add it to MODEL_PRICES.');
  expect(standIns.model).not.toHaveBeenCalled();
});
it('reads mains sleep in hexadecimal without depending on translated labels', () => {
  expect(mainsSleepSeconds('Valeur secteur : 0x00000708\nValeur batterie : 0x00000384')).toBe(1800);
  expect(mainsSleepSeconds('Minimum: 0x00000000\nMaximum: 0xffffffff\nIncrement: 0x00000001\nAC: 0x00000708\nDC: 0x00000384')).toBe(1800);
  expect(mainsSleepSeconds('0x00000708')).toBeNull();
  expect(mainsSleepSeconds('Netzbetrieb: 0x00000000\nAkkubetrieb: 0x00000708')).toBe(0);
  for (const value of ['', '0xZZZZZZZZ', 'unrecognized output']) expect(mainsSleepSeconds(value)).toBeNull();
});
it.each(['0x00000000\n0x00000708', 'unrecognized output'])('reports disabled or unreadable sleep without changing it: %s', async answer => {
  await withDirectory(async cwd => {
    await writeFile(join(cwd, 'ripcord.target.json'), JSON.stringify(targetInput));
    const standIns = services(), io = terminal(), run = standIns.run.getMockImplementation();
    if (!run) throw new Error('Missing mock implementation');
    standIns.run.mockImplementation((command, args) => command === 'powercfg' ? Promise.resolve(answer) : run(command, args));
    expect(await doctor(cwd, {}, io.output, standIns)).toBe(0);
    expect(io.lines.join('\n')).toContain(answer.startsWith('0x') ? 'does not sleep on mains power' : 'sleep time on mains power could not be read');
    expect(standIns.run.mock.calls.filter(([command]) => command === 'powercfg')).toEqual([
      ['powercfg', ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', 'STANDBYIDLE']],
      ['powercfg', ['/query', 'SCHEME_CURRENT', 'SUB_SLEEP', 'HIBERNATEIDLE']],
    ]);
  });
});
it('parses default prices and rejects invalid, duplicate and nonfinite prices', () => {
  expect(defaultModelPrices).toBe('gpt-6.1-terra=1/5/0.05,gpt-6.1-sol=2/10/0.1');
  expect(priceTableFor(['openai:gpt-6.1-terra'], loadConfig({}, '.').priceTable)['openai:gpt-6.1-terra']).toMatchObject({ inputPerMillionUsd: 1, outputPerMillionUsd: 5, cacheReadPerMillionUsd: 0.05 });
  for (const value of ['', 'x=1/2', 'x=-1/2/3', 'x=1/2/3,x=1/2/3', `x=${'9'.repeat(400)}/2/3`]) expect(() => parseModelPrices(value)).toThrow();
});
