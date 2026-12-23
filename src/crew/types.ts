import type { ModelProvider, OmegaModelPrice } from '@future-agi/omega-core';
import type { PublishedAdvisory } from '../github/github.js';
import type { Hub } from '../git/hub.js';

export type PriceTable = Readonly<Record<string, OmegaModelPrice>>;
export interface CrewConfig {
  baseUrl?: string;
  apiKey?: string;
  model: string;
  inspectorModel: string;
  maxRunUsd: number;
  priceTable: PriceTable;
}
export interface CrewDeps {
  config: CrewConfig;
  hub: Pick<Hub, 'git'>;
  traceFile?: string;
  providers?: ModelProvider[];
}
export interface RankInput {
  name: string; pr: number | null; title: string; date: string; files: string[];
  probe: 'clean' | 'conflict' | 'gone'; witness: string | null; laterCommits: number; released: boolean | null;
}
export interface PlanInput {
  change: { name: string; title: string; commit: string; parent: string; pr: number | null };
  base: string; allowedFiles: string[]; diff: string; conflict: string | null;
  laterCommits: { commit: string; title: string; diff: string }[]; feedback: unknown; lessons: string[];
}
export interface InspectInput {
  change: { name: string; title: string; commit: string };
  base: string; candidate: string; changeDiff: string; rollbackDiff: string; evidence: string;
}
export interface HeadlineFacts { counts: Record<string, number>; names: string[]; hours: number; restarts: number }
export interface Ranking {
  order: { name: string; why: string }[]; source: 'crew' | 'newest first'; repaired: string[]; reason?: string;
}
export interface Plan { mustGo: string[]; mustStay: string[]; trap: string; files: string[]; traceId: string }
export interface Inspection {
  verdict: 'no_objection' | 'objection' | 'ignored' | 'unproven_objection'; file?: string; line?: number;
  failingCase?: string; reason?: string; text?: string; traceId: string;
  side?: 'candidate' | 'base'; sawWholeDiff: boolean; withdrawn?: string;
}
export interface CrewRunOptions { signal?: AbortSignal }
export interface CrewSpend {
  /** Known subtotal, not a precise total when unknownCalls is nonzero. */
  microDollars: number;
  unknownCalls: number;
}
export interface Headline { headline: string; sentence: string; source: 'scribe' | 'template'; reason?: string }
export interface AdvisoryChange { name: string; title: string; date: string; files: string[] }
export interface AdvisoryMatch { name: string; quote: string; why: string }
export interface AdvisoryComparison { matches: AdvisoryMatch[]; unchecked: string[] }
export type ReadAdvisoryDiff = (name: string) => Promise<string>;
export interface Crew {
  spentMicros(): number;
  spent(): CrewSpend;
  rankChanges(changes: RankInput[], options?: CrewRunOptions): Promise<Ranking>;
  matchAdvisory(advisory: PublishedAdvisory, changes: AdvisoryChange[], readDiff: ReadAdvisoryDiff, options?: CrewRunOptions): Promise<AdvisoryComparison>;
  planUndo(input: PlanInput, options?: CrewRunOptions): Promise<Plan>;
  inspectUndo(input: InspectInput, options?: CrewRunOptions): Promise<Inspection>;
  writeHeadline(facts: HeadlineFacts, options?: CrewRunOptions): Promise<Headline>;
}
