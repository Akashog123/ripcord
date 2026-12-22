import { expect, it, vi } from 'vitest';
import { createCrew } from '../src/crew/agents.js';
import { createTools } from '../src/pipeline/tools.js';
import { crewReservation } from '../src/pipeline/meter.js';
import { withWorld } from './fixtures/pipeline-world.js';

vi.mock('../src/crew/agents.js', () => ({ createCrew: vi.fn() }));

it('gives the real crew factory only one calls reservation rather than the nights budget', async () => {
  await withWorld(async world => {
    vi.mocked(createCrew).mockReturnValue(world.tools.crew);
    const { config, target, durable, workspace, github, sonar, lessons } = world.tools;
    await createTools(config, target, { durable, workspace, github, sonar, lessons, priceTable: config.priceTable });
    expect(vi.mocked(createCrew).mock.calls[0]?.[0].config.maxRunUsd).toBe(crewReservation(world.tools) / 1_000_000);
    expect(crewReservation(world.tools) / 1_000_000).toBeLessThan(config.maxUsdBudget);
  });
}, 90_000);
