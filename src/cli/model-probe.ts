import { chatCompletionsModel, createProviderFromModel } from '@future-agi/omega-core';
import type { Config } from '../config.js';

export async function modelProbe(config: Config): Promise<void> {
  const provider = config.omegaBaseUrl ? chatCompletionsModel({ id: config.omegaModel,
    model: config.omegaModel.slice(config.omegaModel.indexOf(':') + 1), baseUrl: config.omegaBaseUrl,
    ...(config.omegaApiKey ? { apiKey: config.omegaApiKey } : {}), totalTimeoutMs: 30_000 })
    : createProviderFromModel(config.omegaModel, { ...(config.omegaApiKey ? { apiKey: config.omegaApiKey } : {}), retry: false });
  if (!provider.honorsMaxOutputTokens) throw new Error('The model route cannot enforce the token limit');
  const response = await provider.generate({ agent: { id: 'doctor', name: 'Doctor', model: config.omegaModel, instructions: 'Reply OK.' },
    messages: [{ role: 'user', content: 'Reply OK.' }], tools: [], modalities: ['text'], maxOutputTokens: 16,
    signal: AbortSignal.timeout(30_000) });
  if (response.raw && typeof response.raw === 'object' && 'error' in response.raw) throw new Error('Model returned an error');
  if (!response.content.length) throw new Error('Model returned no answer');
}
