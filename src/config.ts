import { resolve } from 'node:path';
import { z } from 'zod';
import { defaultModelPrices, parseModelPrices } from './model-prices.js';
import type { PriceTable } from './crew/types.js';

function isHttpUrl(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && ['http:', 'https:'].includes(url.protocol);
}

function isSonarUrl(value: string): boolean {
  const url = URL.parse(value);
  return url !== null && (url.protocol === 'https:'
    || (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)));
}

const nonEmpty = z.string().trim().min(1);
const model = z.string().regex(/^[^\s:]+:[^\s:]+$/u);
const schema = z.object({
  MODEL_PRICES: z.string().default(defaultModelPrices),
  OMEGA_MODEL: model.default('openai:gpt-6.1-terra'),
  OMEGA_INSPECTOR_MODEL: model.default('openai:gpt-6.1-sol'),
  OMEGA_BASE_URL: z.string().refine(isHttpUrl).optional(),
  OMEGA_API_KEY: nonEmpty.optional(),
  SONAR_TOKEN: nonEmpty.optional(),
  SONAR_ORG: nonEmpty.optional(),
  SONAR_HOST_URL: z.string().refine(isSonarUrl).optional(),
  TARGET_FILE: nonEmpty.default('./ripcord.target.json'),
  TARGET_REPO_PATH: nonEmpty.default('./target-workspace'),
  SHIFT_DURATION_HOURS: z.coerce.number().gt(0).max(24).default(6.2),
  POLL_COOLDOWN_SECONDS: z.coerce.number().int().min(5).max(3600).default(180),
  MAX_ATTEMPTS_PER_CHANGE: z.coerce.number().int().min(1).max(5).default(3),
  MAX_USD_BUDGET: z.coerce.number().gt(0).default(15),
  WORKERS: z.coerce.number().int().min(1).max(4).default(2),
  TIRION_BIN: nonEmpty.default('tirion'),
  TIRION_TIMEOUT_SECONDS: z.coerce.number().int().min(30).max(3600).default(600),
  TIRION_ENV_PASS: z.string().regex(/^\s*[A-Za-z_]\w*(?:\s*,\s*[A-Za-z_]\w*)*\s*$/u).optional(),
  REPORT_WEBHOOK_URL: nonEmpty.refine(value => URL.parse(value)?.protocol === 'https:').optional(),
});

export interface Config {
  readonly priceTable: PriceTable;
  readonly omegaModel: string;
  readonly omegaInspectorModel: string;
  readonly omegaBaseUrl: string | undefined;
  readonly omegaApiKey: string | undefined;
  readonly sonarToken: string | undefined;
  readonly sonarOrg: string | undefined;
  readonly sonarHostUrl: string | undefined;
  readonly targetFile: string;
  readonly targetRepoPath: string;
  readonly shiftDurationHours: number;
  readonly pollCooldownSeconds: number;
  readonly maxAttemptsPerChange: number;
  readonly maxUsdBudget: number;
  readonly workers: number;
  readonly tirionBin: string;
  readonly tirionTimeoutSeconds: number;
  readonly tirionEnvPass: readonly string[];
  readonly reportWebhookUrl: string | undefined;
  readonly secrets: readonly string[];
}

export class ConfigError extends Error {
  readonly variables: readonly string[];
  constructor(variables: readonly string[]) {
    const names = [...new Set(variables)];
    super(`Invalid configuration: ${names.join(', ')}`);
    this.name = 'ConfigError';
    this.variables = names;
  }
}

export function loadConfig(env: NodeJS.ProcessEnv, cwd: string): Config {
  const input = Object.fromEntries(Object.keys(schema.shape).map(key => [key, env[key] === '' ? undefined : env[key]]));
  const parsed = schema.safeParse(input);
  const problems = parsed.success ? [] : parsed.error.issues.map(issue => String(issue.path[0]));
  if ((input.OMEGA_MODEL ?? 'openai:gpt-6.1-terra') === (input.OMEGA_INSPECTOR_MODEL ?? 'openai:gpt-6.1-sol')) {
    problems.push('OMEGA_INSPECTOR_MODEL');
  }
  if (problems.length > 0 || !parsed.success) throw new ConfigError(problems);
  return toConfig(parsed.data, env, cwd);
}

function toConfig(values: z.infer<typeof schema>, env: NodeJS.ProcessEnv, cwd: string): Config {
  const tirionEnvPass = [...new Set(values.TIRION_ENV_PASS?.split(',').map(name => name.trim()) ?? [])];
  const secrets = [values.OMEGA_API_KEY, values.SONAR_TOKEN, values.REPORT_WEBHOOK_URL,
    ...tirionEnvPass.map(name => env[name]?.trim())].filter((value): value is string => Boolean(value));
  return {
    priceTable: parseModelPrices(values.MODEL_PRICES),
    omegaModel: values.OMEGA_MODEL, omegaInspectorModel: values.OMEGA_INSPECTOR_MODEL,
    omegaBaseUrl: values.OMEGA_BASE_URL, omegaApiKey: values.OMEGA_API_KEY,
    sonarToken: values.SONAR_TOKEN, sonarOrg: values.SONAR_ORG, sonarHostUrl: values.SONAR_HOST_URL,
    targetFile: resolve(cwd, values.TARGET_FILE), targetRepoPath: resolve(cwd, values.TARGET_REPO_PATH),
    shiftDurationHours: values.SHIFT_DURATION_HOURS, pollCooldownSeconds: values.POLL_COOLDOWN_SECONDS,
    maxAttemptsPerChange: values.MAX_ATTEMPTS_PER_CHANGE, maxUsdBudget: values.MAX_USD_BUDGET,
    workers: values.WORKERS, tirionBin: values.TIRION_BIN, tirionTimeoutSeconds: values.TIRION_TIMEOUT_SECONDS,
    tirionEnvPass, reportWebhookUrl: values.REPORT_WEBHOOK_URL, secrets: [...new Set(secrets)],
  };
}
