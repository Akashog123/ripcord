import type { ItemFacts, RewriteResult, WitnessResult } from '../../src/pipeline/tools.js';
import type { RewriteTaskInput } from '../../src/pipeline/texts.js';

export const changeCommit = 'a'.repeat(40);
export const baseCommit = 'b'.repeat(40);
export const finalCommit = 'c'.repeat(40);

export function exactWitness(): WitnessResult {
  return { verdict: 'exact', same: 2515, noticedCount: 2, noticed: [{ file: 'test/a.mjs', name: 'own' }],
    damage: [], checks: [], suite: { same: 2515, passed: 2517, failed: 0, skipped: 0, knownRed: 0, files: 12, durationMs: 1000 }, evidence: 'shift/change/witness.json' };
}

export function rewriteResult(): RewriteResult {
  return { commit: finalCommit, words: 'Removed the feature. Kept the later fix.', sessionId: 'session-1', toolCalls: 3,
    refused: 0, minutes: 1, micros: 10, evidence: 'shift/change/rewrite.json' };
}

export function readyFacts(): ItemFacts {
  return {
    change: { name: 'c-aaaaaaaaaa', title: 'Add feature', commit: changeCommit, parent: baseCommit, pr: 7381,
      merge: true, date: '2026-12-22T00:00:00.000Z', author: 'Person',
      files: { source: ['src/a.mjs'], tests: ['test/a.mjs'], other: [] }, flaw: null, flawFrom: null,
      releasedIn: null, packages: false },
    undo: { state: 'clean', conflicts: { source: [], tests: [], other: [] }, commit: 'd'.repeat(40) },
    witness: exactWitness(), attempts: [], lastEvidence: null, lastStep: null, flaw: null,
    pull: { number: 42, state: 'OPEN', headRefOid: finalCommit, headRefName: 'ripcord/undo-aaaaaaaaaa',
      url: 'https://github.com/test/repository/pull/42', isDraft: false, baseRefName: 'main', isCrossRepository: false },
    gate: { commit: finalCommit, gate: { status: 'OK', conditions: [], newLines: 3 }, issues: [], evidence: 'shift/change/gate.json' },
    trace: { left: [], dropped: [], added: [], sameAsGit: true, diff: null, gitDiff: [], untraceable: [], notRestored: [], olderLost: [], outside: [] },
    inspection: { verdict: 'no_objection', sawWholeDiff: true, traceId: 'trace-1' }, final: finalCommit, writtenByTirion: true,
    status: 'verified', unavailable: null, ended: false, budgetExceeded: false, canary: 'rejected',
    micros: 10, minutes: 1, lessonsUsed: [], testedAt: '2026-12-22T00:01:00.000Z', checkMinutes: 1,
  };
}

export function rewriteInput(): RewriteTaskInput {
  return { change: readyFacts().change, brief: { mustGo: ['The feature'], mustStay: ['The later fix'], trap: 'Keep the guard' },
    files: ['src/a.mjs'], conflict: null, feedback: null, commands: ['node --test test/a.mjs'], markerId: 'fixed-marker-1234' };
}
