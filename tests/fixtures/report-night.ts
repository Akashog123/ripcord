import type { Card, Outcome, ReportFacts } from '../../src/report/index.js';

function session(index: number, words: string): NonNullable<Card['tirion']> {
  return { sessions: ['session-' + String(index)], toolCalls: 18, refused: 1, minutes: 7, micros: 150_000, unknownCalls: 0, estimated: true, words };
}
function sonar(index: number, newLines: number): NonNullable<Card['sonar']> {
  return { gate: 'OK', newLines, issues: [], url: 'https://sonarcloud.io/summary/new_code?id=harbor-web&pullRequest=' + String(7380 + index) };
}
function suite(): NonNullable<Card['suite']> { return { passed: 412, failed: 0, knownRed: 1, skipped: 2 }; }
function pull(index: number): NonNullable<Card['pull']> {
  return { number: 8100 + index, url: 'https://github.com/harbor/web/pull/' + String(8100 + index), draft: false };
}
export function makeCard(index: number, outcome: Outcome, overrides: Partial<Card> = {}): Card {
  const commit = index.toString(16).padStart(10, 'a') + 'a'.repeat(30);
  return {
    name: 'c-' + commit.slice(0, 10), pr: 7380 + index, title: 'Example change ' + String(index), author: 'Test maintainer ' + String(index),
    merged: new Date(Date.UTC(2026, 4, 1, 19, index)).toISOString(), commit, base: 'd'.repeat(40), outcome, sentence: 'No check result was recorded for fixture change ' + String(index) + '.',
    flaw: null, releasedIn: null, control: false, kept: [], unstable: 0, notRestored: [], olderLost: [], outside: [], gitDiff: [], git: { state: 'clean', conflicts: [] }, attempts: [],
    tirion: null, trace: null, noticed: [], suite: null, inspector: null, sonar: null, blockedBy: [], pull: null,
    branch: null, final: null, lessonsUsed: [], traceId: null, testedAt: null, checkMinutes: null, ...overrides,
  };
}
export function fullNight(): ReportFacts {
  const ready = makeCard(1, 'ready', {
    name: 'c-aaaaaaaaa1', title: 'Keep named params on nested routers', author: 'Mina Chen', releasedIn: 'v5.2.1',
    kept: ['docs/Reference/Reply.md'], unstable: 1,
    sentence: 'The nested-router witness fails without the parameter fix.', lessonsUsed: ['Keep the newer prefix'],
    git: { state: 'conflict', conflicts: ['lib/router.ts'] },
    attempts: [
      { number: 1, result: 'failed', step: 'suite', why: 'The newer prefix was removed.', minutes: 9 },
      { number: 2, result: 'passed', step: 'sonar', why: null, minutes: 13 },
    ], tirion: session(1, 'Kept the later route prefix.'),
    trace: { left: 0, added: [{ file: 'lib/router.ts', line: 84, text: 'return match.parent.params;' }], dropped: [], sameAsGit: null },
    noticed: [{ file: 'test/router.test.ts', name: 'keeps nested route parameters' }], suite: suite(),
    inspector: { withdrawn: null, sawWholeDiff: true, verdict: 'no_objection', text: 'The later mount prefix remains in lib/router.ts.' }, sonar: sonar(1, 12), pull: pull(1),
    branch: 'ripcord/undo-router', final: '1'.repeat(40), traceId: 'trace-1', testedAt: '2026-05-02T00:12:44Z', checkMinutes: 4,
  });
  const control = makeCard(2, 'ready', {
    name: 'c-aaaaaaaaa2', title: 'Quote weak ETags consistently', author: 'Ravi Shah', releasedIn: 'v5.2.1', control: true,
    sentence: 'The weak-ETag witness rejects the unquoted value restored by this undo.',
    git: { state: 'clean', conflicts: [] }, trace: { left: 0, added: [], dropped: [], sameAsGit: true },
    attempts: [{ number: 1, result: 'passed', step: 'sonar', why: null, minutes: 11 }], tirion: session(2, 'Restored ETag quoting without touching cache freshness.'),
    noticed: [{ file: 'test/etag.test.ts', name: 'quotes weak entity tags' }], suite: suite(),
    inspector: { withdrawn: null, sawWholeDiff: true, verdict: 'no_objection', text: 'The freshness branch is unchanged in lib/etag.ts.' }, sonar: sonar(2, 7), pull: pull(2),
    branch: 'ripcord/undo-etag', final: '2'.repeat(40), traceId: 'trace-2', testedAt: '2026-05-02T00:31:09Z', checkMinutes: 3,
  });
  const unwitnessed = makeCard(3, 'unwitnessed', {
    name: 'c-aaaaaaaaa3', title: 'Normalize response header casing', author: 'Alex Rivera', releasedIn: 'v5.2.2', control: true,
    sentence: 'The casing undo matches Git, but no header test distinguishes it.', git: { state: 'clean', conflicts: [] },
    trace: { left: 0, added: [], dropped: [], sameAsGit: true }, noticed: [], suite: suite(),
    attempts: [{ number: 1, result: 'passed', step: 'sonar', why: null, minutes: 11 }], tirion: session(3, 'Restored the original header spelling; the tests compare case-insensitively.'),
    inspector: { withdrawn: null, sawWholeDiff: true, verdict: 'no_objection', text: 'Only the header-case helper changes, but coverage cannot tell the versions apart.' }, sonar: sonar(3, 4), pull: { ...pull(3), draft: true },
    branch: 'ripcord/undo-header', final: '3'.repeat(40), traceId: 'trace-3', testedAt: '2026-05-02T00:52:07Z', checkMinutes: 2,
  });
  const tangled = makeCard(4, 'tangled', {
    name: 'c-aaaaaaaaa4', title: 'Flush streamed responses early', author: 'Jules Park', releasedIn: 'v5.2.2',
    sentence: 'The later abort handler depends on this flush.', git: { state: 'conflict', conflicts: ['lib/stream.ts'] },
    olderLost: [{ file: 'lib/stream.ts', line: 42, text: 'if (!signal.aborted) write(chunk);' }],
    blockedBy: [{ commit: 'b'.repeat(40), title: 'Stop writes after abort', pr: 7401 }],
    trace: { left: 0, added: [], dropped: [{ commit: 'b'.repeat(40), title: 'Stop writes after abort', pr: 7401, lines: 3 }], sameAsGit: null },
    attempts: [{ number: 1, result: 'failed', step: 'suite', why: 'The later abort-handler test fails.', minutes: 18 }], tirion: session(4, 'The reverse patch also removed the stream abort guard.'),
    noticed: [{ file: 'test/stream.test.ts', name: 'flushes before the first streamed chunk' }], suite: { passed: 411, failed: 1, knownRed: 1, skipped: 2 },
    inspector: { withdrawn: null, sawWholeDiff: true, verdict: 'objection', text: 'lib/stream.ts:42: an aborted response writes again.' },
    branch: 'ripcord/undo-stream', final: '4'.repeat(40), traceId: 'trace-4', testedAt: '2026-05-02T01:29:34Z', checkMinutes: 5,
  });
  const flaw = makeCard(5, 'brings_back', {
    name: 'c-aaaaaaaaa5', title: 'Reject encoded traversal in static files', author: 'Lena Ortiz', releasedIn: 'v5.2.0', flaw: 'CVE-2026-12345',
    sentence: 'Undoing this restores traversal outside the static root.', git: { state: 'conflict', conflicts: ['lib/static.ts'] },
    trace: { left: 0, added: [], dropped: [], sameAsGit: null }, noticed: [{ file: 'test/static.test.ts', name: 'rejects a percent-encoded parent directory' }], suite: suite(),
    sonar: { gate: 'ERROR', newLines: 8, issues: [{ rule: 'ts:S2083', message: 'User-controlled path reaches the file reader.', file: 'lib/static.ts', line: 71 }], url: 'https://sonarcloud.io/project/issues?id=harbor-web' },
    inspector: { withdrawn: null, sawWholeDiff: true, verdict: 'objection', text: 'The static-root boundary check is absent after the undo.' }, pull: { ...pull(5), draft: true },
    attempts: [{ number: 1, result: 'failed', step: 'sonar', why: 'Path traversal returns.', minutes: 12 }], tirion: session(5, 'The static handler now admits the encoded parent segment; the gate rejected it.'),
    branch: 'ripcord/undo-static', final: '5'.repeat(40), traceId: 'trace-5', testedAt: '2026-05-02T02:01:19Z', checkMinutes: 6,
  });
  const abandoned = makeCard(6, 'gave_up', {
    name: 'c-aaaaaaaaa6', title: 'Parse quoted cookie values', author: 'Sam Okafor', control: true,
    sentence: 'One cookie-parser line remains after the rewrite budget ran out.', git: { state: 'clean', conflicts: [] },
    trace: { left: 1, added: [], dropped: [], sameAsGit: false },
    notRestored: [{ file: 'lib/cookie.ts', line: 51, text: 'return scanQuoted(value);' }],
    gitDiff: [{ file: 'lib/cookie.ts', line: 51, text: 'return scan(value);', side: 'git' }, { file: 'lib/cookie.ts', line: 51, text: 'return scanQuoted(value);', side: 'ours' }],
    attempts: [{ number: 1, result: 'failed', step: 'trace', why: 'One changed parser line remains.', minutes: 15 }], tirion: session(6, 'Could not separate the quoted-cookie scanner from its delimiter changes.'),
    inspector: { withdrawn: null, sawWholeDiff: false, verdict: 'ignored', text: 'The cookie response feels different, without a file or failing case.' },
    branch: 'ripcord/undo-cookie', final: '6'.repeat(40), traceId: 'trace-6',
  });
  const unchecked = makeCard(7, 'not_checked', {
    name: 'c-aaaaaaaaa7', title: 'Bound request body buffering', author: 'Noor Ali', sentence: 'The model service was down when the body-buffer check was due.',
    git: { state: 'conflict', conflicts: ['lib/body.ts'] }, traceId: 'trace-7',
    attempts: [{ number: 1, result: 'stopped', step: 'rewrite', why: 'Model service unavailable.', minutes: 2 }],
  });
  const packages = makeCard(8, 'not_checked', {
    name: 'c-aaaaaaaaa8', pr: null, title: 'Update the MIME database', author: 'Casey Liu', sentence: 'The MIME database undo changes installed packages.',
    git: { state: 'gone', conflicts: [] }, outside: ['node_modules/mime-db/db.json'],
  });
  return {
    mode: 'live', shift: '2026-05-02-2300', writtenAt: '2026-05-02T06:00:21+00:00', repo: 'harbor/web', base: 'd'.repeat(40), baseTitle: 'Keep abort handling after flush',
    started: '2026-05-01T23:00:19Z', ended: '2026-05-02T06:00:21Z', plannedEnd: '2026-05-02T06:00:00Z', workedMinutes: 134, idleMinutes: 269,
    restarts: [], scope: { taken: 8, left: { old: 4, limit: 2 } },
    baseline: { tests: 415, files: 28, checks: [{ name: 'test', state: 'green' }, { name: 'lint', state: 'green' }, { name: 'typecheck', state: 'green' }], knownRed: [{ file: 'test/tls.test.ts', name: 'renews a short-lived certificate' }], unstable: [{ file: 'test/stream.test.ts', name: 'closes a socket before timeout' }], excluded: [{ file: 'test/browser.test.ts', reason: 'No browser on this worker.' }] },
    canary: { result: 'rejected', pull: 'https://github.com/harbor/web/pull/8100', conditions: ['Known null dereference rejected.'] },
    spend: { unknownRuns: 0, tirionMicros: 900_000, omegaMicros: 240_000, unknownCalls: 0, estimated: true, note: 'Local price estimates, not a bill.' },
    sonarFound: 1, gateErrors: 1, headline: 'Two cords, no midnight merges', sentence: 'Two tested rollbacks await a person. The c-aaaaaaaaa5 static-file fix must stay.',
    cards: [ready, control, unwitnessed, tangled, flaw, abandoned, unchecked, packages],
    lessons: [{ text: 'Keep the newer prefix', from: 'c-aaaaaaaaa1', usedBy: ['c-aaaaaaaaa2'] }],
    confessions: [{ kind: 'step-result', item: '2026-05-02-2300/c-aaaaaaaaa1', at: '2026-05-02T03:40:20Z', text: 'c-aaaaaaaaa1: The first router attempt forgot that later code still has a job.' }],
    outages: [{ service: 'Models', minutes: 17 }],
  };
}
export function emptyNight(): ReportFacts {
  return { ...fullNight(), headline: 'A quiet night', sentence: 'No changes were taken into scope.', cards: [], scope: { taken: 0, left: {} }, baseline: null, workedMinutes: 0, idleMinutes: 420, restarts: [], lessons: [], confessions: [], outages: [], spend: { tirionMicros: 0, omegaMicros: 0, unknownCalls: 0, estimated: false, note: 'No paid work recorded.' }, sonarFound: 0, gateErrors: 0, canary: { result: 'unknown', pull: null, conditions: [] } };
}
export function killedNight(): ReportFacts {
  return { ...fullNight(), ended: null, restarts: [
    { at: '2026-05-02T00:41:39Z', downMinutes: 3, interrupted: [{ item: 'c-aaaaaaaaa1', step: 'rewrite' }], kept: 10 },
    { at: '2026-05-02T02:12:59Z', downMinutes: 5, interrupted: [], kept: 20 },
  ] };
}
