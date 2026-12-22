import { join } from 'node:path';
import type { ModelProvider } from '@future-agi/omega-core';
import { createCrew, type CrewConfig, type InspectInput, type PlanInput, type RankInput } from '../../src/crew/agents.js';
import type { Git } from '../../src/git/git.js';
import { temporary } from '../helpers.js';

export const config: CrewConfig = { model: 'test', inspectorModel: 'test', maxRunUsd: 2,
  priceTable: { test: { inputPerMillionUsd: 1, outputPerMillionUsd: 1 } } };
export const fakeGit: Git = { run() { return Promise.resolve(''); }, resolveCommit() { return Promise.resolve('a'.repeat(40)); } };
export async function crewWith(provider: ModelProvider, git: Git = fakeGit) {
  return createCrew({ config, providers: [provider], hub: { git }, traceFile: join(await temporary(), 'trace.json') });
}
export function change(index = 1): RankInput {
  return { name: `c-${String(index).padStart(10, '0')}`, pr: null, title: 'A change',
    date: new Date(Date.UTC(2026, 0, index)).toISOString(), files: ['tracked.txt'], probe: 'conflict',
    witness: null, laterCommits: 1, released: false };
}
export const planInput: PlanInput = { change: { name: 'c-1234567890', title: 'Change', commit: 'a'.repeat(40), parent: 'b'.repeat(40), pr: null },
  base: 'c'.repeat(40), allowedFiles: ['tracked.txt'], diff: 'change diff', conflict: null, laterCommits: [], feedback: null, lessons: [] };
export const inspectionInput: InspectInput = { change: { name: 'c-1234567890', title: 'Change', commit: 'a'.repeat(40) },
  base: 'b'.repeat(40), candidate: 'c'.repeat(40), changeDiff: 'change diff', rollbackDiff: 'rollback diff', evidence: 'Tests passed' };
export const brief = { mustGo: ['New behaviour'], mustStay: ['Later fix'], trap: 'Do not remove the later fix', files: ['tracked.txt'] };
export const survey = JSON.stringify({ groups: [{ risk: 'conflict', names: [change().name] }] });
export const free = { billing: 'free', honorsMaxOutputTokens: true,
  hardBudget: { estimateInputTokens: () => 100_000 } } as const;
