import { cacheRateAdjustmentUsd, estimateHardRequestInputTokens, type ModelProvider, type ModelRequest, type ModelUsage } from '@future-agi/omega-core';
import type { PriceTable } from './types.js';

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function hasTokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function reportedUsage(usage: ModelUsage): ModelUsage {
  return { inputTokens: count(usage.inputTokens), outputTokens: count(usage.outputTokens),
    reasoningTokens: count(usage.reasoningTokens), cacheReadInputTokens: count(usage.cacheReadInputTokens),
    cacheWriteInputTokens: count(usage.cacheWriteInputTokens), cacheWrite1hInputTokens: count(usage.cacheWrite1hInputTokens) };
}

function reservedMicros(provider: ModelProvider, request: ModelRequest, prices: PriceTable, maxRunUsd: number): number {
  const price = prices[provider.id];
  if (!price) return maxRunUsd * 1_000_000;
  const input = provider.hardBudget?.estimateInputTokens(request) ?? estimateHardRequestInputTokens(request.messages, request.tools);
  const inputRate = Math.max(price.inputPerMillionUsd, price.cacheReadPerMillionUsd ?? 0,
    price.cacheWritePerMillionUsd ?? price.inputPerMillionUsd * (provider.cacheWriteTtl ? 1.25 : 1),
    price.cacheWrite1hPerMillionUsd ?? price.inputPerMillionUsd * (provider.cacheWriteTtl === '1h' ? 2 : 1));
  return Math.ceil(input * inputRate + (request.maxOutputTokens ?? 8_000) * price.outputPerMillionUsd);
}

export function trackSpend(prices: PriceTable, maxRunUsd: number) {
  let micros = 0;
  const unknown = new Map<symbol, number>();
  function begin(provider: ModelProvider, request: ModelRequest) {
    const id = Symbol();
    unknown.set(id, reservedMicros(provider, request, prices, maxRunUsd));
    return {
      cancel() { unknown.delete(id); },
      complete(reported: ModelUsage | undefined) {
        const price = prices[provider.id];
        if (!price || reported === undefined || !hasTokenCount(reported.inputTokens) || !hasTokenCount(reported.outputTokens)) return;
        unknown.delete(id);
        const usage = reportedUsage(reported);
        micros += count(usage.inputTokens) * price.inputPerMillionUsd
          + (count(usage.outputTokens) + count(usage.reasoningTokens)) * price.outputPerMillionUsd
          + cacheRateAdjustmentUsd(usage, price) * 1_000_000;
      },
    };
  }
  return { begin, spent: () => ({ microDollars: Math.round(micros), unknownCalls: unknown.size }),
    spentMicros: () => Math.round(micros) + Math.ceil([...unknown.values()].reduce((sum, value) => sum + value, 0)) };
}
