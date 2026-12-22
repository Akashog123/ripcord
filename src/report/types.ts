export type Outcome = 'ready' | 'unwitnessed' | 'tangled' | 'brings_back' | 'gave_up' | 'not_checked';
export interface CommitRef { commit: string; title: string; pr: number | null }
export interface Card {
  name: string; pr: number | null; title: string; author: string; merged: string; commit: string; base: string;
  outcome: Outcome; sentence: string; flaw: string | null; flawFrom?: 'message' | 'code' | 'crew' | 'date' | null; releasedIn: string | null;
  control: boolean;
  kept: string[]; unstable: number;
  notRestored: { file: string; line: number; text: string }[];
  olderLost: { file: string; line: number; text: string }[];
  outside: string[];
  gitDiff: { file: string; line: number; text: string; side: 'git' | 'ours' }[];
  git: { state: 'clean' | 'conflict' | 'gone' | 'unknown'; conflicts: string[] };
  attempts: { number: number; result: 'passed' | 'failed' | 'stopped'; step: string | null; why: string | null; minutes: number }[];
  tirion: { sessions: string[]; toolCalls: number; refused: number; minutes: number; micros: number; unknownCalls: number; estimated: boolean; words: string } | null;
  trace: { left: number; addedCount?: number; added: { file: string; line: number; text: string }[]; dropped: (CommitRef & { lines: number })[]; sameAsGit: boolean | null } | null;
  noticed: { file: string; name: string }[];
  noticedCount?: number;
  suite: { passed: number; failed: number; knownRed: number; skipped: number } | null;
  // collectFacts must map crew.inspector.withdrawn to Card.inspector.withdrawn (missing becomes null), even for verdict no_objection.
  inspector: { withdrawn: string | null; verdict: 'no_objection' | 'objection' | 'ignored' | 'unproven_objection' | 'withdrawn'; text: string | null; sawWholeDiff: boolean } | null;
  recounted?: { file: string; line: number; old: string; new: string }[];
  sonarReanalyses?: number;
  sonar: { gate: 'OK' | 'ERROR' | 'WARN' | 'NONE'; newLines: number | null; issues: { rule: string; message: string; file: string; line: number | null }[]; url: string } | null;
  blockedBy: CommitRef[]; pull: { number: number; url: string; draft: boolean } | null; branch: string | null; final: string | null;
  lessonsUsed: string[]; traceId: string | null; testedAt: string | null; checkMinutes: number | null;
}
export interface ReportFacts {
  mode: 'live' | 'drill'; shift: string; repo: string; base: string; baseTitle: string;
  writtenAt?: string;
  spans?: { name: string; from: string; to: string }[];
  utcOffsetMinutes?: number;
  pendingCards?: Card[];
  program?: { version: string; commit: string | null };
  versions?: Record<string, string>;
  changes?: (CommitRef & { name: string })[];
  started: string; ended: string | null; plannedEnd: string; workedMinutes: number | null; idleMinutes: number | null;
  traces?: { id: string; file: string }[];
  starts?: { at: string; item: string; step?: string }[];
  restarts: { at: string; downMinutes: number | null; interrupted: { item: string | null; step: string | null }[]; kept: number; stoppedByHand?: boolean }[];
  scope: { taken: number; left: Record<string, number> };
  baseline: { tests: number; files: number; checks: { name: string; state: 'green' | 'red' }[]; knownRed: { file: string; name: string }[]; unstable: { file: string; name: string }[]; excluded: { file: string; reason: string }[] } | null;
  canary: { result: 'rejected' | 'not_rejected' | 'unknown'; pull: string | null; conditions: string[] };
  spend: { reservedMicros?: number; unknownRuns?: number; tirionMicros: number; omegaMicros: number; unknownCalls: number; estimated: boolean; note: string };
  sonarFound: number; gateErrors: number;
  headline: string; sentence: string; collectedHeadline?: boolean;
  cards: Card[]; lessons: { text: string; from: string; usedBy: string[] }[];
  crashes?: { steps: number; recovered: number };
  confessions: { at: string; text: string; kind: string; item: string | null }[];
  outages: { service: string; minutes: number | null; from?: string; to?: string }[];
}
