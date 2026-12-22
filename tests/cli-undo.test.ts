import { expect, it, vi } from 'vitest';
import { MergeDifference, undoCard, type UndoServices } from '../src/cli/undo.js';
import { Unavailable } from '../src/durable/errors.js';
import { makeCard } from './fixtures/report-night.js';
import { terminal } from './fixtures/cli-world.js';
const base = 'a'.repeat(40), final = 'b'.repeat(40), merged = 'c'.repeat(40);
function setup() {
  const card = makeCard(1, 'ready', { final, base, pull: { number: 12, url: 'https://github.com/test/repo/pull/12', draft: false } });
  const services = { pull: vi.fn<UndoServices['pull']>(() => Promise.resolve({ state: 'OPEN', headRefOid: final, baseRefName: 'main' })),
    gate: vi.fn<UndoServices['gate']>(() => Promise.resolve('OK')), main: vi.fn<UndoServices['main']>(() => Promise.resolve(base)),
    firstParent: vi.fn<UndoServices['firstParent']>(() => Promise.resolve(base)),
    testedMain: vi.fn<UndoServices['testedMain']>(() => Promise.resolve(base)),
    recordMerge: vi.fn<UndoServices['recordMerge']>(),
    checkMerge: vi.fn<UndoServices['checkMerge']>(), ready: vi.fn<UndoServices['ready']>(),
    merge: vi.fn<UndoServices['merge']>(() => Promise.resolve(merged)), mergeCommit: vi.fn<UndoServices['mergeCommit']>(() => Promise.resolve(merged)) };
  return { card, services };
}
it('checks in order, confirms, rechecks main and pins the merge head', async () => {
  const { card, services } = setup();
  const io = terminal([card.name], true);
  await undoCard(card, base, 'main', false, services, io.output);
  expect(services.main).toHaveBeenCalledTimes(3);
  expect(services.firstParent).toHaveBeenCalledWith(merged);
  expect(services.merge).toHaveBeenCalledWith({ number: 12, head: final, base: 'main' });
  expect(io.lines.at(-1)).toContain(merged);
  expect(io.prompts).toHaveLength(1);
  expect(services.mergeCommit).not.toHaveBeenCalled();
});
it.each(['unwitnessed', 'tangled', 'gave_up', 'not_checked'] as const)('refuses %s before contacting services', async outcome => {
  const { card, services } = setup();
  card.outcome = outcome;
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toMatchObject({ exitCode: 3 });
  expect(services.pull).not.toHaveBeenCalled();
});
it('refuses a moved head before asking SonarQube', async () => {
  const { card, services } = setup();
  services.pull.mockResolvedValue({ state: 'OPEN', headRefOid: merged, baseRefName: 'main' });
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toMatchObject({ exitCode: 3 });
  expect(services.gate).not.toHaveBeenCalled();
});
it('refuses a red gate, a changed merge or a second main movement', async () => {
  for (const fault of ['gate', 'merge', 'race']) {
    const { card, services } = setup();
    if (fault === 'gate') services.gate.mockResolvedValue('ERROR');
    if (fault === 'merge') { services.main.mockResolvedValue(merged); services.checkMerge.mockRejectedValue(new Error('Red suite')); }
    if (fault === 'race') services.main.mockResolvedValueOnce(base).mockResolvedValue(merged);
    await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toMatchObject({ exitCode: 3 });
    expect(services.merge).not.toHaveBeenCalled();
  }
});
it('uses the card base instead of the night base and falls back for an older card', async () => {
  const { card, services } = setup(), io = terminal();
  await undoCard(card, merged, 'main', true, services, io.output);
  expect(services.checkMerge).not.toHaveBeenCalled();
  card.base = '';
  await undoCard(card, base, 'main', true, services, io.output);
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
  await undoCard(card, base, 'main', true, services, io.output);
  expect(services.checkMerge).toHaveBeenCalledWith(card, merged);
  expect(services.merge).toHaveBeenCalledOnce();
});
it('never lets --yes answer an advisory and refuses unattended confirmation', async () => {
  const { card, services } = setup();
  await expect(undoCard(card, base, 'main', false, services, terminal().output)).rejects.toMatchObject({ exitCode: 3 });
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  for (const io of [terminal(), terminal(['wrong'], true)]) await expect(undoCard(card, base, 'main', true, services, io.output)).rejects.toMatchObject({ exitCode: 3 });
  expect(services.merge).not.toHaveBeenCalled();
  await expect(undoCard(card, base, 'main', true, services, terminal([card.flaw], true).output)).rejects.toMatchObject({ exitCode: 3 });
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
  await undoCard(card, base, 'main', true, services, terminal([card.flaw, card.name], true).output);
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
  await expect(undoCard(card, base, 'main', true, services, terminal(answers, interactive).output))
    .rejects.toMatchObject({ exitCode: 3 });
  expect(services.pull).toHaveBeenCalledOnce();
  expect(services.gate).toHaveBeenCalledOnce();
  expect(services.main).toHaveBeenCalledOnce();
  expect(services.ready).not.toHaveBeenCalled();
  expect(services.merge).not.toHaveBeenCalled();
  expect(services.mergeCommit).not.toHaveBeenCalled();
});
it('reconciles an already merged advisory without asking for approval or making mutations', async () => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  const io = terminal();
  await undoCard(card, base, 'main', true, services, io.output);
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
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toMatchObject({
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
  await undoCard(card, base, 'main', true, services, terminal().output);
  expect(services.recordMerge).toHaveBeenCalledWith(merged, final);
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).resolves.toBeUndefined();
  expect(services.testedMain).toHaveBeenCalledWith(merged);
  expect(services.checkMerge).toHaveBeenCalledOnce();
  expect(services.merge).toHaveBeenCalledOnce();
});
it('reports an already merged combination without a local test record as unknown, not refused', async () => {
  const { card, services } = setup(), io = terminal();
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  services.testedMain.mockResolvedValue(null);
  await expect(undoCard(card, base, 'main', true, services, io.output)).resolves.toBeUndefined();
  expect(io.lines.at(-1)).toBe(`Already merged: ${merged}. It is not known here whether this combination was tested.`);
  expect(services.firstParent).not.toHaveBeenCalled();
});
it.each(['test/500s.test.js', 'connectionTimeout.test.js'])('treats damage in %s as a refusal, not an outage', async name => {
  const { card, services } = setup();
  services.main.mockResolvedValue(merged);
  services.checkMerge.mockRejectedValue(new MergeDifference([name]));
  const refused = undoCard(card, base, 'main', true, services, terminal().output);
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
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toThrow(reason);
  expect(services.mergeCommit).not.toHaveBeenCalled();
});
it('reports draft removal even when a head moves after both typed answers', async () => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  card.pull = { number: 12, url: 'https://github.com/test/repo/pull/12', draft: true };
  services.pull.mockResolvedValueOnce({ state: 'OPEN', headRefOid: final, baseRefName: 'main' })
    .mockResolvedValueOnce({ state: 'OPEN', headRefOid: merged, baseRefName: 'main' });
  await expect(undoCard(card, base, 'main', true, services, terminal([card.flaw, card.name], true).output))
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
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toThrow(reason);
  expect(error.message).not.toContain('fourth');
  expect(services.merge).not.toHaveBeenCalled();
});
it.each(['rejected', 'not_rejected', 'unknown'] as const)('warns before both advisory answers when the canary was %s', async canary => {
  const { card, services } = setup();
  card.outcome = 'brings_back'; card.flaw = 'CVE-2026-12345';
  const io = terminal([card.flaw, card.name], true), ask = io.output.question.bind(io.output);
  const warning = 'SonarQube did not reject the planted bug that night, so its OK says little.';
  io.output.question = prompt => { expect(io.lines.includes(warning)).toBe(canary !== 'rejected'); return ask(prompt); };
  await undoCard(card, base, 'main', true, services, io.output, canary);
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
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toThrow('main moved after confirmation');
  expect(services.merge).not.toHaveBeenCalled();
  expect(services.firstParent).not.toHaveBeenCalled();
});
it('reports the untested parent after a successful merge with exit 3', async () => {
  const { card, services } = setup(), io = terminal();
  services.firstParent.mockResolvedValue(final);
  await expect(undoCard(card, base, 'main', true, services, io.output)).rejects.toMatchObject({
    exitCode: 3, message: `Merged, but main had moved to ${final}. This combination was not tested: run the suite on main now.` });
  expect(services.merge).toHaveBeenCalledOnce();
  expect(io.lines.at(-1)).toBe(`Merged: ${merged}`);
});
it('does not claim an unknown merge when only the parent lookup failed', async () => {
  const { card, services } = setup();
  services.firstParent.mockRejectedValue(new Error('offline'));
  const refusal = undoCard(card, base, 'main', true, services, terminal().output);
  await expect(refusal).rejects.toMatchObject({ exitCode: 3 });
  await expect(refusal).rejects.toThrow('first parent could not be checked');
  expect(services.merge).toHaveBeenCalledOnce();
});
it('reports an unknown merge response and reconciles an already merged retry', async () => {
  const { card, services } = setup();
  services.merge.mockRejectedValue(new Error('GitHub unreachable'));
  await expect(undoCard(card, base, 'main', true, services, terminal().output)).rejects.toThrow('Nothing is known to be merged');
  services.pull.mockResolvedValue({ state: 'MERGED', headRefOid: final, baseRefName: 'main' });
  const io = terminal();
  await undoCard(card, base, 'main', true, services, io.output);
  expect(io.lines.at(-1)).toContain(`Already merged: ${merged}`);
  expect(services.merge).toHaveBeenCalledOnce();
});
