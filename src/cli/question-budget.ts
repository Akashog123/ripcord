import type { Config } from '../config.js';
import { priceTableFor } from '../model-prices.js';
import { CREW_CAP_MICROS, crewReservation } from '../pipeline/meter.js';

const INSPECTION_INPUT_TOKENS = 150_000;
const INSPECTION_OUTPUT_TOKENS = 8_000;

export function budgetProblem(config: Config): string | undefined {
  const prices = priceTableFor([config.omegaModel, config.omegaInspectorModel], config.priceTable);
  const cost = Math.ceil(Math.max(...Object.values(prices).map(price =>
    INSPECTION_INPUT_TOKENS * price.inputPerMillionUsd + INSPECTION_OUTPUT_TOKENS * price.outputPerMillionUsd)));
  const reserved = crewReservation({ config });
  if (reserved >= cost) return undefined;
  const money = (micros: number): string => `$${(micros / 1_000_000).toFixed(2)}`;
  const reason = `The limit of $${config.maxUsdBudget.toFixed(2)} is too small: each question to the crew gets ${money(reserved)} and can cost ${money(cost)}.`;
  if (cost > CREW_CAP_MICROS) return `${reason} Use cheaper models or prices that fit the ${money(CREW_CAP_MICROS)} question cap.`;
  const least = Math.ceil(cost * Math.max(2, config.workers * config.maxAttemptsPerChange) * 4 / 1_000_000);
  return `${reason} Use at least $${String(least)}, or fewer workers.`;
}
