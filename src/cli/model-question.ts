import { chatCompletionsModel, createProviderFromModel } from '@future-agi/omega-core';
import type { Config } from '../config.js';
import { outputRedactor, terminalText } from './terminal.js';

type ModelConfig = Pick<Config, 'omegaModel' | 'omegaBaseUrl' | 'omegaApiKey'>;
async function question(config: ModelConfig): Promise<void> {
  const provider = config.omegaBaseUrl ? chatCompletionsModel({ id: config.omegaModel,
    model: config.omegaModel.slice(config.omegaModel.indexOf(':') + 1), baseUrl: config.omegaBaseUrl,
    ...(config.omegaApiKey ? { apiKey: config.omegaApiKey } : {}), totalTimeoutMs: 30_000 })
    : createProviderFromModel(config.omegaModel, { ...(config.omegaApiKey ? { apiKey: config.omegaApiKey } : {}), retry: false, totalTimeoutMs: 30_000 });
  if (!provider.honorsMaxOutputTokens) throw new Error('The model route cannot enforce the token limit');
  const response = await provider.generate({ agent: { id: 'doctor', name: 'Doctor', model: config.omegaModel, instructions: 'Reply OK.' },
    messages: [{ role: 'user', content: 'Reply OK.' }], tools: [], modalities: ['text'], maxOutputTokens: 16,
    signal: AbortSignal.timeout(30_000) });
  if (response.raw && typeof response.raw === 'object' && 'error' in response.raw) throw new Error('Model returned an error');
  if (!response.content.length) throw new Error('Model returned no answer');
}
export async function modelQuestion(env: NodeJS.ProcessEnv): Promise<number> {
  try {
    await question({ omegaModel: env.OMEGA_MODEL ?? '', omegaBaseUrl: env.OMEGA_BASE_URL, omegaApiKey: env.OMEGA_API_KEY });
    return 0;
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    process.stderr.write(terminalText(outputRedactor(env, true)(reason)).slice(0, 1000) + '\n');
    return 1;
  }
}
