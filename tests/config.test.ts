import { resolve } from 'node:path';
import { inspect } from 'node:util';
import { afterEach, expect, test, vi } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.js';

const cwd = resolve('.ripcord', 'test-tmp', 'config');
afterEach(() => vi.unstubAllEnvs());

test('uses all defaults without consulting process.env', () => {
  vi.stubEnv('OMEGA_MODEL', 'broken');
  vi.stubEnv('MODEL_PRICES', 'broken');
  expect(loadConfig({}, cwd)).toEqual({
    priceTable: {
      'gpt-6.1-terra': { inputPerMillionUsd: 1, outputPerMillionUsd: 5, cacheReadPerMillionUsd: 0.05 },
      'gpt-6.1-sol': { inputPerMillionUsd: 2, outputPerMillionUsd: 10, cacheReadPerMillionUsd: 0.1 },
    },
    omegaModel: 'openai:gpt-6.1-terra', omegaInspectorModel: 'openai:gpt-6.1-sol',
    omegaBaseUrl: undefined, omegaApiKey: undefined, sonarToken: undefined, sonarOrg: undefined,
    sonarHostUrl: undefined, targetFile: resolve(cwd, 'ripcord.target.json'),
    targetRepoPath: resolve(cwd, 'target-workspace'), shiftDurationHours: 6.2, pollCooldownSeconds: 180,
    maxAttemptsPerChange: 3, maxUsdBudget: 15, workers: 2, tirionBin: 'tirion', tirionTimeoutSeconds: 600,
    tirionEnvPass: [], reportWebhookUrl: undefined, secrets: [],
  });
});

test('maps every setting, trims secrets and resolves paths without side effects', () => {
  const env = Object.freeze({ MODEL_PRICES: 'compatible:crew=3/15/0.3,compatible:inspector=4/20/0.4',
    OMEGA_MODEL: 'compatible:crew', OMEGA_INSPECTOR_MODEL: 'compatible:inspector',
    OMEGA_BASE_URL: 'http://inference.example.test/v1', OMEGA_API_KEY: '  fixture-provider-key\n',
    SONAR_TOKEN: 'fixture-sonar-key\r\n', SONAR_ORG: 'org', SONAR_HOST_URL: 'http://localhost:9000',
    TARGET_FILE: '../target.json', TARGET_REPO_PATH: '../repo', SHIFT_DURATION_HOURS: '24',
    POLL_COOLDOWN_SECONDS: '3600', MAX_ATTEMPTS_PER_CHANGE: '5', MAX_USD_BUDGET: '1000000.5',
    WORKERS: '4', TIRION_BIN: 'tools/tirion', TIRION_TIMEOUT_SECONDS: '3600',
    TIRION_ENV_PASS: 'PROXY_KEY, CUSTOM,PROXY_KEY', PROXY_KEY: 'fixture-proxy-key\n', CUSTOM: 'fixture-custom',
    REPORT_WEBHOOK_URL: 'https://reports.example.test/credential\n' });
  const before = process.cwd();
  expect(loadConfig(env, cwd)).toEqual({
    priceTable: {
      'compatible:crew': { inputPerMillionUsd: 3, outputPerMillionUsd: 15, cacheReadPerMillionUsd: 0.3 },
      'compatible:inspector': { inputPerMillionUsd: 4, outputPerMillionUsd: 20, cacheReadPerMillionUsd: 0.4 },
    },
    omegaModel: env.OMEGA_MODEL, omegaInspectorModel: env.OMEGA_INSPECTOR_MODEL,
    omegaBaseUrl: env.OMEGA_BASE_URL, omegaApiKey: 'fixture-provider-key', sonarToken: 'fixture-sonar-key',
    sonarOrg: 'org', sonarHostUrl: env.SONAR_HOST_URL, targetFile: resolve(cwd, '../target.json'),
    targetRepoPath: resolve(cwd, '../repo'), shiftDurationHours: 24, pollCooldownSeconds: 3600,
    maxAttemptsPerChange: 5, maxUsdBudget: 1000000.5, workers: 4, tirionBin: env.TIRION_BIN,
    tirionTimeoutSeconds: 3600, tirionEnvPass: ['PROXY_KEY', 'CUSTOM'], reportWebhookUrl: env.REPORT_WEBHOOK_URL.trim(),
    secrets: ['fixture-provider-key', 'fixture-sonar-key', env.REPORT_WEBHOOK_URL.trim(), 'fixture-proxy-key', 'fixture-custom'] });
  expect(process.cwd()).toBe(before);
});

test('treats empty strings as unset and deduplicates even short secrets', () => {
  const names = ['MODEL_PRICES', 'OMEGA_MODEL', 'OMEGA_INSPECTOR_MODEL', 'OMEGA_BASE_URL', 'OMEGA_API_KEY', 'SONAR_TOKEN',
    'SONAR_ORG', 'SONAR_HOST_URL', 'TARGET_FILE', 'TARGET_REPO_PATH', 'SHIFT_DURATION_HOURS',
    'POLL_COOLDOWN_SECONDS', 'MAX_ATTEMPTS_PER_CHANGE', 'MAX_USD_BUDGET', 'WORKERS', 'TIRION_BIN',
    'TIRION_TIMEOUT_SECONDS', 'TIRION_ENV_PASS', 'REPORT_WEBHOOK_URL'];
  expect(loadConfig(Object.fromEntries(names.map(name => [name, ''])), cwd)).toEqual(loadConfig({}, cwd));
  expect(loadConfig({ OMEGA_API_KEY: 'short', SONAR_TOKEN: 'short' }, cwd).secrets).toEqual(['short']);
  const path = resolve(cwd, 'absolute');
  expect(loadConfig({ TARGET_FILE: path, TARGET_REPO_PATH: path }, cwd)).toMatchObject({ targetFile: path, targetRepoPath: path });
});

test.each(['https://sonar.example.test:9443/api', 'http://localhost:9000', 'http://127.0.0.1:9000', 'http://[::1]:9000'])
('accepts Sonar host %s', host => {
  expect(loadConfig({ SONAR_HOST_URL: host }, cwd).sonarHostUrl).toBe(host);
});

test.each([
  ['OMEGA_MODEL', 'missing-provider'], ['OMEGA_MODEL', ':model'], ['OMEGA_MODEL', 'provider:'],
  ['OMEGA_MODEL', 'a:b:c'], ['OMEGA_MODEL', 'a:bad model'], ['OMEGA_INSPECTOR_MODEL', 'broken'],
  ['OMEGA_INSPECTOR_MODEL', 'openai:gpt-6.1-terra'], ['OMEGA_BASE_URL', 'not-a-url'],
  ['OMEGA_BASE_URL', 'file:///model'], ['SONAR_ORG', '   '], ['SONAR_HOST_URL', 'not-a-url'],
  ['SONAR_HOST_URL', 'http://remote.example.test'], ['SONAR_HOST_URL', 'http://localhost.evil.test'],
  ['SONAR_HOST_URL', 'ftp://localhost'], ['TARGET_REPO_PATH', '   '], ['TARGET_FILE', '   '],
  ['SHIFT_DURATION_HOURS', '0'], ['SHIFT_DURATION_HOURS', '-1'], ['SHIFT_DURATION_HOURS', '24.001'],
  ['SHIFT_DURATION_HOURS', 'NaN'], ['SHIFT_DURATION_HOURS', 'Infinity'], ['POLL_COOLDOWN_SECONDS', '4'],
  ['POLL_COOLDOWN_SECONDS', '3601'], ['POLL_COOLDOWN_SECONDS', '5.5'], ['MAX_ATTEMPTS_PER_CHANGE', '0'],
  ['MAX_ATTEMPTS_PER_CHANGE', '6'], ['MAX_ATTEMPTS_PER_CHANGE', '1.5'], ['MAX_USD_BUDGET', '0'],
  ['MAX_USD_BUDGET', '-0.01'], ['MAX_USD_BUDGET', 'Infinity'], ['MAX_USD_BUDGET', 'unlimited'],
  ['TIRION_BIN', '   '], ['TIRION_TIMEOUT_SECONDS', '29'], ['TIRION_TIMEOUT_SECONDS', '3601'],
  ['TIRION_TIMEOUT_SECONDS', '30.5'], ['REPORT_WEBHOOK_URL', 'http://localhost/hook'],
  ['REPORT_WEBHOOK_URL', 'not-a-url'], ['WORKERS', '0'], ['WORKERS', '5'], ['WORKERS', '1.5'],
  ['TIRION_ENV_PASS', 'BAD=VALUE'], ['TIRION_ENV_PASS', 'A,,B'], ['TIRION_ENV_PASS', '   '],
])('rejects invalid %s', (variable, value) => {
  expect(() => loadConfig({ [variable]: value }, cwd)).toThrow(ConfigError);
  expect(() => loadConfig({ [variable]: value }, cwd)).toThrow(variable);
});

test('accepts lower boundaries and removes obsolete target settings', () => {
  expect(loadConfig({ SHIFT_DURATION_HOURS: '0.1', POLL_COOLDOWN_SECONDS: '5', MAX_ATTEMPTS_PER_CHANGE: '1',
    WORKERS: '1', MAX_USD_BUDGET: '0.01', TIRION_TIMEOUT_SECONDS: '30', GATE_MODE: 'obsolete' }, cwd))
    .toMatchObject({ shiftDurationHours: 0.1, pollCooldownSeconds: 5, maxAttemptsPerChange: 1,
      workers: 1, maxUsdBudget: 0.01, tirionTimeoutSeconds: 30 });
});

test('collects independent and cross-field failures without exposing any values', () => {
  const env = { OMEGA_MODEL: 'private-invalid-model', OMEGA_INSPECTOR_MODEL: 'private-invalid-model',
    OMEGA_BASE_URL: 'private-invalid-endpoint', OMEGA_API_KEY: 'private-fixture-key',
    MAX_USD_BUDGET: 'private-budget', REPORT_WEBHOOK_URL: 'http://private-webhook.example.test/credential' };
  let failure: unknown;
  try { loadConfig(env, cwd); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(ConfigError);
  if (!(failure instanceof ConfigError)) throw new Error('Expected ConfigError');
  expect(failure.variables).toEqual(['OMEGA_MODEL', 'OMEGA_INSPECTOR_MODEL', 'OMEGA_BASE_URL', 'MAX_USD_BUDGET', 'REPORT_WEBHOOK_URL']);
  const serialized = `${failure.message}\n${JSON.stringify(failure)}\n${inspect(failure)}`;
  for (const value of Object.values(env)) expect(serialized).not.toContain(value);
});
