import { fileURLToPath } from 'node:url';
import type { Config } from '../config.js';
import { Unavailable } from '../durable/errors.js';
import { baseEnv, runProcess } from '../process/run-process.js';
import { outputRedactor } from './terminal.js';

interface ProbeOptions { run?: typeof runProcess; entry?: string; prefix?: readonly string[]; timeoutMs?: number }
const vendorKeys: Record<string, readonly string[]> = {
  openai: ['OPENAI_API_KEY'], anthropic: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'], claude: ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN'],
  google: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  groq: ['GROQ_API_KEY'], openrouter: ['OPENROUTER_API_KEY'], xai: ['XAI_API_KEY'], grok: ['XAI_API_KEY'],
  deepseek: ['DEEPSEEK_API_KEY'], mistral: ['MISTRAL_API_KEY'],
};
export function modelProbeEnvironment(config: Config, source: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env = baseEnv(source);
  env.OMEGA_MODEL = config.omegaModel;
  if (config.omegaBaseUrl) env.OMEGA_BASE_URL = config.omegaBaseUrl;
  if (config.omegaApiKey) env.OMEGA_API_KEY = config.omegaApiKey;
  if (!config.omegaApiKey && !config.omegaBaseUrl) {
    for (const name of [...vendorKeys[config.omegaModel.split(':')[0] ?? ''] ?? [], 'AGENTCC_API_KEY']) {
      if (source[name]) env[name] = source[name];
    }
  }
  return env;
}
export async function modelProbe(config: Config, cwd = process.cwd(), source = process.env, options: ProbeOptions = {}): Promise<void> {
  const redact = outputRedactor(source, true);
  const result = await (options.run ?? runProcess)({ command: process.execPath,
    args: [...options.prefix ?? [], options.entry ?? fileURLToPath(new URL('../index.js', import.meta.url)), '_model-probe'],
    cwd, env: modelProbeEnvironment(config, source), timeoutMs: options.timeoutMs ?? 35_000, maxOutputBytes: 4096, redact });
  if (result.timedOut) throw new Unavailable('Model probe reached its time limit');
  if (result.exitCode !== 0 || result.spawnError || result.aborted || result.lingering || result.truncated) {
    throw new Error(redact(result.stderr || result.spawnError?.message || 'Model probe did not finish'));
  }
}
