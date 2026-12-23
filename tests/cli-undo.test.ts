import { expect, expectTypeOf, it, vi } from 'vitest';
import { MergeDifference, undoCard, type UndoFacts, type UndoServices } from '../src/cli/undo.js';
import { Unavailable } from '../src/durable/errors.js';
import { makeCard } from './fixtures/report-night.js';
import { terminal } from './fixtures/cli-world.js';
import { advisory } from './fixtures/advisories.js';
import type { Card } from '../src/report/types.js';
const base = 'a'.repeat(40), final = 'b'.repeat(40), merged = 'c'.repeat(40);
function setup() {
  const card = makeCard(1, 'ready', { final, base, pull: { number: 12, url: 'https://github.com/test/repo/pull/12', draft: false } });
  const services = {
    advisoryHistory: vi.fn<UndoServices['advisoryHistory']>(() => ({ ids: [], unchecked: [], started: '2030-01-01T00:00:00Z' })),
    publishedAdvisories: vi.fn<UndoServices['publishedAdvisories']>(() => Promise.resolve([])),
    pull: vi.fn<UndoServices['pull']>(() => Promise.resolve({ state: 'OPEN', headRefOid: final, baseRefName: 'main' })),
    gate: vi.fn<UndoServices['gate']>(() => Promise.resolve('OK')), main: vi.fn<UndoServices['main']>(() => Promise.resolve(base)),
    firstParent: vi.fn<UndoServices['firstParent']>(() => Promise.resolve(base)),
    testedMain: vi.fn<UndoServices['testedMain']>(() => Promise.resolve(base)),
    recordMerge: vi.fn<UndoServices['recordMerge']>(),
    checkMerge: vi.fn<UndoServices['checkMerge']>(), ready: vi.fn<UndoServices['ready']>(),
    merge: vi.fn<UndoServices['merge']>(() => Promise.resolve(merged)), mergeCommit: vi.fn<UndoServices['mergeCommit']>(() => Promise.resolve(merged)) };
  return { card, services };
}
function usualFacts(): UndoFacts { return { cards: [], pendingCards: [], repo: 'unknown' }; }
it('requires open-card facts at the undo boundary', () => {
  expectTypeOf<UndoFacts['pendingCards']>().toEqualTypeOf<Card[]>();
});
function securityFacts(card: Card, flaw: string | null = 'GHSA-5jx6-q7gq-p2vm') {
  const fix = makeCard(2, 'brings_back', { commit: '6866f50c18' + 'a'.repeat(30), pr: null, flaw });
  card.suite = { passed: 10, failed: 0, knownRed: 0, skipped: 0 };
  card.trace = { left: 0, added: [], sameAsGit: false, dropped: [{ ...fix, lines: 19 }] };
  return { cards: [card, fix], pendingCards: [], repo: 'test/repo' };
}
const securityWarning = 'Look at this first: it changes 19 lines of the security fix 6866f50c18 (GHSA-5jx6-q7gq-p2vm). Its tests still pass, but check that the protection is still there.';
it.each([true, false])('warns about changed security-fix lines before confirmation, with --yes=%s', async yes => {
  const { card, services } = setup();
  const facts = securityFacts(card), io = terminal([card.name], true);
  if (card.pull !== null) card.pull.draft = true;
  io.output.question = prompt => {
    expect(io.lines).toContain(securityWarning);
    expect(services.ready).not.toHaveBeenCalled();
    expect(services.merge).not.toHaveBeenCalled();
    io.prompts.push(prompt);
    return Promise.resolve(card.name);
  };
  const run = () => undoCard(card, base, 'main', yes, services, io.output, 'rejected', facts);
  if (yes) {
    await expect(run()).rejects.toMatchObject({ exitCode: 3,
      message: 'This rollback changes lines of a security fix; run npx ripcord undo without --yes and type the change name in a terminal.' });
    expect(io.prompts).toEqual([]);
    expect(services.ready).not.toHaveBeenCalled();
    expect(services.merge).not.toHaveBeenCalled();
    expect(services.recordMerge).not.toHaveBeenCalled();
  } else {
    await run();
    expect(io.prompts).toEqual([`Type ${card.name}: `]);
    expect(services.ready).toHaveBeenCalledWith(12, final);
    expect(services.merge).toHaveBeenCalledOnce();
  }
  expect(io.lines).toContain(securityWarning);
});
it.each([{ interactive: false, answer: '' }, { interactive: true, answer: 'wrong' }])('requires the typed change name for security-fix lines: %j', async ({ interactive, answer }) => {
  const { card, services } = setup(), io = terminal([answer], interactive);
  const facts = securityFacts(card);
  await expect(undoCard(card, base, 'main', false, services, io.output, 'rejected', facts)).rejects.toMatchObject({ exitCode: 3 });
  expect(io.lines).toContain(securityWarning);
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
});
it.each(['crew', 'date'] as const)('refuses --yes for an unfinished security fix supported by %s evidence', async flawFrom => {
  const { card, services } = setup(), io = terminal();
  const stored = securityFacts(card);
  const facts = { cards: [card], repo: stored.repo,
    pendingCards: stored.cards.filter(other => other !== card).map(fix => ({ ...fix, flawFrom })) };
  await expect(undoCard(card, base, 'main', true, services, io.output, 'rejected', facts)).rejects.toMatchObject({ exitCode: 3,
    message: `This rollback changes lines of ${flawFrom === 'date' ? 'what looks like a security fix' : 'a security fix'}; run npx ripcord undo without --yes and type the change name in a terminal.` });
  expect(io.lines).toContain(flawFrom === 'date'
    ? securityWarning.replace('of the security fix', 'of a change that looks like a security fix') : securityWarning);
  expect(services.merge).not.toHaveBeenCalled();
});

it.each([true, false])('qualifies --yes warnings only when every named fix relies on dates: %s', datesOnly => {
  const { card, services } = setup(), io = terminal();
  const facts = securityFacts(card);
  const first = facts.cards[1];
  if (!first || !card.trace) throw new Error('Missing security fixture');
  first.flawFrom = 'date';
  const second = makeCard(3, 'brings_back', { flaw: 'GHSA-aaaa-bbbb-0002', flawFrom: datesOnly ? 'date' : 'crew' });
  facts.cards.push(second);
  card.trace.dropped.push({ ...second, lines: 2 });
  return expect(undoCard(card, base, 'main', true, services, io.output, 'rejected', facts)).rejects.toMatchObject({ exitCode: 3,
    message: `This rollback changes lines of ${datesOnly ? 'what looks like a security fix' : 'a security fix'}; run npx ripcord undo without --yes and type the change name in a terminal.` });
});

it('still accepts --yes when the dropped commit has no known flaw', async () => {
  const { card, services } = setup(), io = terminal();
  await undoCard(card, base, 'main', true, services, io.output, 'rejected', securityFacts(card, null));
  expect(io.lines.join('\n')).not.toContain('Look at this first:');
  expect(io.prompts).toEqual([]);
  expect(services.merge).toHaveBeenCalledOnce();
});
it('checks in order, confirms, rechecks main and pins the merge head', async () => {
  const { card, services } = setup();
  const io = terminal([card.name], true);
  await undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts());
  expect(services.main).toHaveBeenCalledTimes(3);
  expect(services.firstParent).toHaveBeenCalledWith(merged);
  expect(services.merge).toHaveBeenCalledWith({ number: 12, head: final, base: 'main' });
  expect(io.lines.at(-1)).toContain(merged);
  expect(io.prompts).toHaveLength(1);
  expect(services.mergeCommit).not.toHaveBeenCalled();
});
it('reads published advisories before an interactive confirmation, even when there is nothing new', async () => {
  const { card, services } = setup(), io = terminal([card.name], true);
  io.output.question = prompt => {
    expect(services.publishedAdvisories).toHaveBeenCalledOnce();
    expect(io.lines).toContain('Published advisories: none since that night');
    io.prompts.push(prompt);
    return Promise.resolve(card.name);
  };
  await undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts());
  expect(services.merge).toHaveBeenCalledOnce();
});

it.each([false, true])('requires typed approval for new advisories, with --yes=%s', async yes => {
  const { card, services } = setup();
  const entry = advisory(1, { summary: '\u001b[31mUnsafe\nsummary\u202e' });
  services.publishedAdvisories.mockResolvedValue([entry]);
  const io = terminal([card.name], true);
  if (yes) await expect(undoCard(card, base, 'main', yes, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  else await undoCard(card, base, 'main', yes, services, io.output, 'unknown', usualFacts());
  expect(io.lines).toContain('Published since that night:');
  expect(io.lines).toContain(`${entry.ghsa_id} \\u001b[31mUnsafe\\u000asummary\\u202e`);
  expect(io.lines).toContain('Check that this change did not fix one of them.');
  expect(services.merge).toHaveBeenCalledTimes(yes ? 0 : 1);
});

it.each([false, true])('refuses new advisories without an interactive terminal, with --yes=%s', async yes => {
  const { card, services } = setup();
  services.publishedAdvisories.mockResolvedValue([advisory()]);
  const io = terminal([card.name], false);
  await expect(undoCard(card, base, 'main', yes, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(io.prompts).toEqual([]);
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
});

it.each([true, false])('warns when advisory retrieval fails, interactive=%s', async interactive => {
  const { card, services } = setup();
  services.publishedAdvisories.mockRejectedValue(new Unavailable('private transport details'));
  const io = terminal([card.name], interactive);
  await expect(undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(io.lines).toContain('Published advisories: not known');
  expect(io.lines.join('\n')).not.toContain('private transport details');
  expect(services.merge).not.toHaveBeenCalled();
  if (interactive) await undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts());
  else await expect(undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).toHaveBeenCalledTimes(interactive ? 1 : 0);
});

it.each([false, true])('shows unchecked ids and never accepts --yes, interactive=%s', async interactive => {
  const { card, services } = setup();
  services.advisoryHistory.mockReturnValue({ ids: [advisory().ghsa_id], unchecked: [advisory().ghsa_id], started: '2030-01-01T00:00:00Z' });
  services.publishedAdvisories.mockResolvedValue([advisory()]);
  const io = terminal([card.name], interactive);
  await expect(undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(io.lines).toContain('Could not be compared with the changes that night:');
  expect(io.lines).toContain(advisory().ghsa_id);
  expect(io.lines).toContain('Published advisories: none since that night');
  expect(services.merge).not.toHaveBeenCalled();
  if (interactive) await undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts());
  else await expect(undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).toHaveBeenCalledTimes(interactive ? 1 : 0);
});

it('uses known ids rather than publication dates and ignores withdrawn entries', async () => {
  const { card, services } = setup();
  services.advisoryHistory.mockReturnValue({ ids: [advisory().ghsa_id], unchecked: [], started: '2030-01-01T00:00:00Z' });
  services.publishedAdvisories.mockResolvedValue([advisory(), advisory(2, { withdrawn_at: '2030-01-02T00:00:00Z' })]);
  await undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts());
  expect(services.merge).toHaveBeenCalledOnce();
  services.publishedAdvisories.mockResolvedValue([advisory(3, { published_at: '2029-01-01T00:00:00Z' })]);
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).toHaveBeenCalledOnce();
});

it('requires review of a night without comparison, and still lists advisories since its start', async () => {
  const { card, services } = setup();
  delete card.flawFrom;
  services.advisoryHistory.mockReturnValue({ ids: null, unchecked: [], started: '2030-01-01T12:00:00Z' });
  services.publishedAdvisories.mockResolvedValue([advisory(), advisory(2, { published_at: '2030-01-01T11:59:59Z' })]);
  const io = terminal([card.name], true);
  await expect(undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).not.toHaveBeenCalled();
  expect(io.lines).toContain('Published advisories: that night did not compare them with its changes');
  expect(io.lines).not.toContain('Published advisories: none since that night');
  await undoCard(card, base, 'main', false, services, io.output, 'unknown', usualFacts());
  expect(services.merge).toHaveBeenCalledOnce();
  services.publishedAdvisories.mockResolvedValue([advisory(3, { published_at: '2030-01-01T12:00:01Z' })]);
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).toHaveBeenCalledOnce();
});

it.each([{ yes: true, interactive: true }, { yes: true, interactive: false },
  { yes: false, interactive: true }, { yes: false, interactive: false }])('requires review when a night has no known-advisory event: %j', async ({ yes, interactive }) => {
  const { card, services } = setup();
  services.advisoryHistory.mockReturnValue({ ids: null, unchecked: [], started: '2030-01-01T00:00:00Z' });
  const io = terminal([card.name], interactive);
  const run = () => undoCard(card, base, 'main', yes, services, io.output, 'unknown', usualFacts());
  if (!yes && interactive) {
    await run();
    expect(io.prompts).toEqual([`Type ${card.name}: `]);
    expect(services.merge).toHaveBeenCalledOnce();
  } else {
    await expect(run()).rejects.toMatchObject({ exitCode: 3 });
    expect(io.prompts).toEqual([]);
    expect(services.ready).not.toHaveBeenCalled();
    expect(services.merge).not.toHaveBeenCalled();
  }
  expect(io.lines).toContain('Published advisories: that night did not compare them with its changes');
  expect(io.lines).not.toContain('Published advisories: none since that night');
  expect(services.publishedAdvisories).toHaveBeenCalledOnce();
});

it.each(['unwitnessed', 'tangled', 'gave_up', 'not_checked'] as const)('refuses %s before contacting services', async outcome => {
  const { card, services } = setup();
  card.outcome = outcome;
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.pull).not.toHaveBeenCalled();
});
it('refuses a moved head before asking SonarQube', async () => {
  const { card, services } = setup();
  services.pull.mockResolvedValue({ state: 'OPEN', headRefOid: merged, baseRefName: 'main' });
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.gate).not.toHaveBeenCalled();
});
it('refuses a red gate, a changed merge or a second main movement', async () => {
  for (const fault of ['gate', 'merge', 'race']) {
    const { card, services } = setup();
    if (fault === 'gate') services.gate.mockResolvedValue('ERROR');
    if (fault === 'merge') { services.main.mockResolvedValue(merged); services.checkMerge.mockRejectedValue(new Error('Red suite')); }
    if (fault === 'race') services.main.mockResolvedValueOnce(base).mockResolvedValue(merged);
    await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
    expect(services.merge).not.toHaveBeenCalled();
  }
});
it('uses the card base instead of the night base and falls back for an older card', async () => {
  const { card, services } = setup(), io = terminal();
  await undoCard(card, merged, 'main', true, services, io.output, 'unknown', usualFacts());
  expect(services.checkMerge).not.toHaveBeenCalled();
  card.base = '';
  await undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts());
  expect(services.checkMerge).not.toHaveBeenCalled();
});
it('checks a moved main merge before merging', async () => {
  const { card, services } = setup();
  services.main.mockResolvedValue(merged);
  services.firstParent.mockResolvedValue(merged);
  card.checkMinutes = 0.5;
  const io = terminal();
  services.checkMerge.mockImplementation(() => {
    expect(io.lines.at(-1)).toMatch(/^\d{2}:\d{2} Main moved since that night\. Running the suite on today's main, then on the merge, about 30 s\.$/u);
    return Promise.resolve();
  });
  await undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts());
  expect(services.checkMerge).toHaveBeenCalledWith(card, merged);
  expect(services.merge).toHaveBeenCalledOnce();
});
it('never lets --yes answer an advisory and refuses unattended confirmation', async () => {
  const { card, services } = setup();
  await expect(undoCard(card, base, 'main', false, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  for (const io of [terminal(), terminal(['wrong'], true)]) await expect(undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).not.toHaveBeenCalled();
  await expect(undoCard(card, base, 'main', true, services, terminal([card.flaw], true).output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
  await undoCard(card, base, 'main', true, services, terminal([card.flaw, card.name], true).output, 'unknown', usualFacts());
  expect(services.ready).toHaveBeenCalledWith(12, final);
  expect(services.pull).toHaveBeenCalledTimes(6);
  expect(services.merge).toHaveBeenCalledOnce();
});
it.each([
  { flaw: null, answers: [], interactive: true },
  { flaw: 'CVE-2026-12345', answers: [], interactive: false },
  { flaw: 'CVE-2026-12345', answers: ['wrong'], interactive: true },
  { flaw: 'CVE-2026-12345', answers: ['CVE-2026-12345'], interactive: true },
  { flaw: 'CVE-2026-12345', answers: ['CVE-2026-12345', 'wrong'], interactive: true },
])('refuses an incomplete advisory approval without making mutations: %j', async ({ flaw, answers, interactive }) => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = flaw;
  await expect(undoCard(card, base, 'main', true, services, terminal(answers, interactive).output, 'unknown', usualFacts()))
    .rejects.toMatchObject({ exitCode: 3 });
  expect(services.pull).toHaveBeenCalledOnce();
  expect(services.gate).toHaveBeenCalledOnce();
  expect(services.main).toHaveBeenCalledOnce();
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
  expect(services.mergeCommit).not.toHaveBeenCalled();
});
it.each(['GHSA-a', 'GHSA-b'])('accepts exactly one of several advisory ids: %s', async id => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'GHSA-a or GHSA-b';
  const io = terminal([id, card.name], true);
  await undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts());
  expect(io.prompts[0]).toBe('Type the advisory GHSA-a or GHSA-b: ');
  expect(services.ready).toHaveBeenCalledWith(12, final);
  expect(services.merge).toHaveBeenCalledOnce();
});

it.each(['GHSA-a or GHSA-b', ' GHSA-a', 'GHSA-a ', 'GHSA', 'ghsa-a'])('refuses an inexact advisory id: %s', async id => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'GHSA-a or GHSA-b';
  await expect(undoCard(card, base, 'main', true, services, terminal([id, card.name], true).output, 'unknown', usualFacts())).rejects.toMatchObject({ exitCode: 3 });
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
});

it('reconciles an already merged advisory without asking for approval or making mutations', async () => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  const io = terminal();
  await undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts());
  expect(io.lines.at(-1)).toContain(`Already merged: ${merged}`);
  expect(io.prompts).toEqual([]);
  expect(services.pull).toHaveBeenCalledOnce();
  expect(services.mergeCommit).toHaveBeenCalledWith(12);
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
});
it('checks the actual parent again on an already merged retry', async () => {
  const { card, services } = setup();
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  services.firstParent.mockResolvedValue(final);
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toMatchObject({
    exitCode: 3, message: `Merged, but main had moved to ${final}. This combination was not tested: run the suite on main now.` });
  expect(services.merge).not.toHaveBeenCalled();
});
it('remembers the tested moved main across a repeated undo', async () => {
  const { card, services } = setup();
  services.main.mockResolvedValue(final);
  services.firstParent.mockResolvedValue(final);
  services.recordMerge.mockImplementation((commit, main) => {
    expect(commit).toBe(merged);
    services.testedMain.mockResolvedValue(main);
    return Promise.resolve();
  });
  await undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts());
  expect(services.recordMerge).toHaveBeenCalledWith(merged, final);
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).resolves.toBeUndefined();
  expect(services.testedMain).toHaveBeenCalledWith(merged);
  expect(services.checkMerge).toHaveBeenCalledOnce();
  expect(services.merge).toHaveBeenCalledOnce();
});
it('reports an already merged combination without a local test record as unknown, not refused', async () => {
  const { card, services } = setup(), io = terminal();
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  services.testedMain.mockResolvedValue(null);
  await expect(undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts())).resolves.toBeUndefined();
  expect(io.lines.at(-1)).toBe(`Already merged: ${merged}. It is not known here whether this combination was tested.`);
  expect(services.firstParent).not.toHaveBeenCalled();
});
it.each(['test/500s.test.js', 'connectionTimeout.test.js'])('treats damage in %s as a refusal, not an outage', async name => {
  const { card, services } = setup();
  services.main.mockResolvedValue(merged);
  services.checkMerge.mockRejectedValue(new MergeDifference([name]));
  const refused = undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts());
  await expect(refused).rejects.toMatchObject({ exitCode: 3 });
  await expect(refused).rejects.toThrow(`The merge differs from the baseline: ${name}`);
  expect(services.merge).not.toHaveBeenCalled();
});
it.each([
  { error: new Error('The pull request head moved'), reason: 'head moved' },
  { error: new Error('The pull request base changed'), reason: 'base changed' },
  { error: new Error('The pull request is closed'), reason: 'closed' },
  { error: new Unavailable('network details'), reason: 'GitHub was not reachable' },
])('preserves a refused merge reason: $reason', async ({ error, reason }) => {
  const { card, services } = setup();
  services.merge.mockRejectedValue(error);
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toThrow(reason);
  expect(services.mergeCommit).not.toHaveBeenCalled();
});
it('reports draft removal even when a head moves after both typed answers', async () => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  card.pull = { number: 12, url: 'https://github.com/test/repo/pull/12', draft: true };
  services.pull.mockResolvedValueOnce({ state: 'OPEN', headRefOid: final, baseRefName: 'main' })
    .mockResolvedValueOnce({ state: 'OPEN', headRefOid: merged, baseRefName: 'main' });
  await expect(undoCard(card, base, 'main', true, services, terminal([card.flaw, card.name], true).output, 'unknown', usualFacts()))
    .rejects.toThrow('head moved. The pull request is no longer a draft.');
  expect(services.ready).toHaveBeenCalledWith(12, final);
  expect(services.merge).not.toHaveBeenCalled();
});
it.each([
  { error: new Error('Installation failed'), reason: 'could not be checked: Installation failed' },
  { error: new Error('Could not remove the merge folder'), reason: 'could not be checked: Could not remove' },
  { error: new MergeDifference(['a.test: case a', 'lint', 'typecheck', 'fourth']), reason: 'differs from the baseline: a.test: case a; lint; typecheck' },
])('distinguishes an unavailable check from differences: $reason', async ({ error, reason }) => {
  const { card, services } = setup();
  services.main.mockResolvedValue(merged); services.checkMerge.mockRejectedValue(error);
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toThrow(reason);
  expect(error.message).not.toContain('fourth');
  expect(services.merge).not.toHaveBeenCalled();
});
it.each(['rejected', 'not_rejected', 'unknown'] as const)('warns before both advisory answers when the canary was %s', async canary => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  const io = terminal([card.flaw, card.name], true), ask = io.output.question.bind(io.output);
  const warning = 'SonarQube did not reject the planted bug that night, so its OK says little.';
  io.output.question = prompt => { expect(io.lines.includes(warning)).toBe(canary !== 'rejected'); return ask(prompt); };
  await undoCard(card, base, 'main', true, services, io.output, canary, usualFacts());
  expect(io.prompts).toHaveLength(2);
  expect(services.merge).toHaveBeenCalledOnce();
});
it.each(['ready', 'pull'] as const)('refuses main moving during the final %s', async phase => {
  const { card, services } = setup();
  card.pull = { number: 12, url: 'https://github.com/test/repo/pull/12', draft: true };
  const move = () => { services.main.mockResolvedValue(merged); };
  if (phase === 'ready') services.ready.mockImplementation(() => { move(); return Promise.resolve(); });
  else services.pull.mockImplementationOnce(() => Promise.resolve({ state: 'OPEN', headRefOid: final, baseRefName: 'main' }))
    .mockImplementationOnce(() => { move(); return Promise.resolve({ state: 'OPEN', headRefOid: final, baseRefName: 'main' }); });
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toThrow('main moved after confirmation');
  expect(services.merge).not.toHaveBeenCalled();
  expect(services.firstParent).not.toHaveBeenCalled();
});
it('reports the untested parent after a successful merge with exit 3', async () => {
  const { card, services } = setup(), io = terminal();
  services.firstParent.mockResolvedValue(final);
  await expect(undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts())).rejects.toMatchObject({
    exitCode: 3, message: `Merged, but main had moved to ${final}. This combination was not tested: run the suite on main now.` });
  expect(services.merge).toHaveBeenCalledOnce();
  expect(io.lines.at(-1)).toBe(`Merged: ${merged}`);
});
it('does not claim an unknown merge when only the parent lookup failed', async () => {
  const { card, services } = setup();
  services.firstParent.mockRejectedValue(new Error('offline'));
  const refusal = undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts());
  await expect(refusal).rejects.toMatchObject({ exitCode: 3 });
  await expect(refusal).rejects.toThrow('first parent could not be checked');
  expect(services.merge).toHaveBeenCalledOnce();
});
it('reports an unknown merge response and reconciles an already merged retry', async () => {
  const { card, services } = setup();
  services.merge.mockRejectedValue(new Error('GitHub unreachable'));
  await expect(undoCard(card, base, 'main', true, services, terminal().output, 'unknown', usualFacts())).rejects.toThrow('Nothing is known to be merged');
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  const io = terminal();
  await undoCard(card, base, 'main', true, services, io.output, 'unknown', usualFacts());
  expect(io.lines.at(-1)).toContain(`Already merged: ${merged}`);
  expect(services.merge).toHaveBeenCalledOnce();
});
