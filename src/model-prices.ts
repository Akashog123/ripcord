import type { PriceTable } from './crew/types.js';

export const defaultModelPrices = 'gpt-6.1-terra=1/5/0.05,gpt-6.1-sol=2/10/0.1';

export function parseModelPrices(text: string): PriceTable {
  const prices: Record<string, PriceTable[string]> = {};
  for (const entry of text.split(',')) {
    const match = /^\s*([^\s=,]+)=(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)\s*$/u.exec(entry);
    if (!match) throw new Error('Invalid MODEL_PRICES; use model=input/output/cached dollars per million tokens.');
    const [, name = '', input, output, cached] = match;
    const rates = [Number(input), Number(output), Number(cached)];
    if (rates.some(rate => !Number.isFinite(rate)) || Object.hasOwn(prices, name)) {
      throw new Error('Invalid MODEL_PRICES; use unique models and finite prices.');
    }
    prices[name] = { inputPerMillionUsd: Number(input), outputPerMillionUsd: Number(output), cacheReadPerMillionUsd: Number(cached) };
  }
  return prices;
}

export function priceTableFor(models: readonly string[], prices: PriceTable): PriceTable {
  return Object.fromEntries(models.map(model => {
    const price = prices[model] ?? prices[model.slice(model.indexOf(':') + 1)];
    if (!price) throw new Error(`No price for ${model}; add it to MODEL_PRICES.`);
    return [model, price];
  }));
}
