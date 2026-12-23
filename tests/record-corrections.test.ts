import { it } from 'vitest';
import { recordCases } from './fixtures/record-corrections.js';

it.each(recordCases)('%s', async (_name, run) => { await run(); });
