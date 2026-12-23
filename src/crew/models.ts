import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { chatCompletionsModel, createProviderFromModel, FileTraceSink, OMEGA_MODEL_PROVIDER_PHYSICAL_MAP, type ModelProvider, type OmegaAppOptions } from '@future-agi/omega-core';
import { errorSummary, isModelDown, modelUnavailable, requestWasRejected } from './errors.js';
import { trackSpend } from './spend.js';
import { runOptions, throwIfStopped } from './run.js';
export { isModelDown } from './errors.js';
import type { CrewConfig } from './types.js';
export type { CrewConfig, PriceTable } from './types.js';

function bodyStatus(details: Record<string, unknown>): number {
  for (const value of [details.code, details.status]) {
    if (typeof value === 'number' && value >= 400) return value;
  }
  const labels = [details.type, details.code].filter((value): value is string => typeof value === 'string');
  if (labels.includes('invalid_schema')) return 400;
  if (labels.some(value => /^(?:server_error|internal_error|internal_server_error|service_unavailable|service_unavailable_error|api_error|server_is_overloaded)$/iu.test(value))) return 503;
  if (labels.some(value => /^rate_limit/iu.test(value))) return 429;
  return 200;
}

function checkResponse(raw: unknown): void {
  if (typeof raw !== 'object' || raw === null || !('error' in raw)) return;
  const failure = raw.error;
  if (typeof failure !== 'string' && (typeof failure !== 'object' || failure === null)) return;
  const details = { ...raw, ...(typeof failure === 'string' ? { message: failure } : failure) };
  const message = 'message' in details && typeof details.message === 'string' ? details.message : JSON.stringify(failure);
  throw Object.assign(new Error(message, { cause: failure }), { status: bodyStatus(details), headers: 'headers' in raw ? raw.headers : undefined });
}

function measured(provider: ModelProvider, spending: ReturnType<typeof trackSpend>): ModelProvider {
  const map = provider[OMEGA_MODEL_PROVIDER_PHYSICAL_MAP];
  if (map) return map(inner => measured(inner, spending));
  const generate: ModelProvider['generate'] = async request => {
    throwIfStopped();
    const call = spending.begin(provider, request);
    let hasUsage = false;
    try {
      const response = await provider.generate({ ...request, ...runOptions() });
      throwIfStopped();
      hasUsage = response.usage !== undefined;
      // Reported usage still counts when the response body carries an error.
      call.complete(response.usage);
      checkResponse(response.raw);
      return response;
    }
    catch (error) {
      throwIfStopped();
      if (!hasUsage && requestWasRejected(error)) call.cancel();
      throw error;
    }
  };
  return callLayer(provider, generate);
}

function callLayer(provider: ModelProvider, generate: ModelProvider['generate']): ModelProvider {
  // Own call properties keep Omega from rebuilding away this layer, including on frozen providers.
  const layer = Object.create(provider) as ModelProvider;
  Object.defineProperties(layer, { generate: { value: generate }, stream: { value: undefined } });
  return new Proxy(layer, { get(target, key) {
    if (key === 'generate' || key === 'stream') return Reflect.get(target, key) as unknown;
    return Reflect.get(provider, key, provider) as unknown;
  } });
}

function guarded(provider: ModelProvider, spending: ReturnType<typeof trackSpend>, apiKey?: string): ModelProvider {
  const metered = measured(provider, spending);
  return callLayer(metered, async request => {
    try {
      return await metered.generate(request);
    } catch (error) {
      throwIfStopped();
      if (error instanceof SyntaxError || isModelDown(error)) throw modelUnavailable(error, 'Model service unavailable', apiKey);
      throw new Error(`Model request failed: ${errorSummary(error, apiKey)}`);
    }
  });
}

function modelDiagnostics(trace: FileTraceSink, apiKey?: string): NonNullable<OmegaAppOptions['middleware']>[number] {
  return { name: 'crew-model-diagnostics', async wrapModelCall(request, next, context) {
    try { return await next(request); }
    catch (error) {
      throwIfStopped();
      // Omega's failure event deliberately omits messages. Record only our cleaned diagnostic.
      await trace.record({ id: randomUUID(), traceId: context.traceId, runId: context.runId,
        kind: 'run.checkpointed', timestamp: new Date().toISOString(),
        data: { checkpointKind: 'crew_model_failure', model: context.agent.model, turn: context.turn,
          reason: errorSummary(error, apiKey) } });
      throw error;
    }
  } };
}

export function modelProvider(model: string, baseUrl?: string, apiKey?: string, probe = false): ModelProvider {
  const options = { ...(apiKey === undefined ? {} : { apiKey }), ...(probe ? { totalTimeoutMs: 30_000 } : {}) };
  return baseUrl ? chatCompletionsModel({ id: model, model: model.slice(model.indexOf(':') + 1), baseUrl, ...options })
    : createProviderFromModel(model, { ...options, ...(probe ? { retry: false } : {}) });
}

export function createModels(config: CrewConfig, providers?: ModelProvider[], traceFile?: string) {
  const supplied = providers ?? [...new Set([config.model, config.inspectorModel])].map(model =>
    modelProvider(model, config.baseUrl, config.apiKey));
  const spending = trackSpend(config.priceTable, config.maxRunUsd);
  const safeProviders = supplied.map(provider => guarded(provider, spending, config.apiKey));
  const trace = new FileTraceSink(traceFile ?? join('.ripcord', 'traces', `${randomUUID()}.json`));
  const options: OmegaAppOptions = {
    providers: safeProviders, maxTurns: 16, autoTracing: false,
    trace, middleware: [modelDiagnostics(trace, config.apiKey)],
    spendBudget: { maxRunUsd: config.maxRunUsd, priceTable: config.priceTable, reserveOutputTokens: 8_000 },
  };
  return { providers: safeProviders, options, spentMicros: spending.spentMicros, spent: spending.spent };
}
