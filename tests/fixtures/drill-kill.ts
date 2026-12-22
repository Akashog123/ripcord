import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from 'vitest';
import { countText } from '../../src/durable/count.js';
import { Ledger } from '../../src/durable/ledger.js';
import { clock } from '../../src/report/time.js';
import { object } from '../../src/report/collect-journal.js';
import { restartFacts } from '../../src/report/collect-history.js';
import { active, assertComplete, drill, finished, knownOutcomes } from './drill-world.js';
import { withDirectory } from './repo.js';

export async function resumesAfterKill(killAt: number): Promise<void> {
  await withDirectory(async cwd => {
    const interrupted = await drill(cwd, ['--kill-at', String(killAt)]);
    expect(interrupted.exitCode).not.toBe(0);
    expect(interrupted.stdout).not.toContain('10 of 10 outcomes as expected');
    const root = await active(cwd);
    const before = finished(root);
    const resumed = await drill(cwd);
    expect(resumed.exitCode, resumed.stdout + resumed.stderr).toBe(0);
    expect(await active(cwd)).toBe(root);
    expect(resumed.stdout).toMatch(/DRILL RESUME/u);
    expect(resumed.stdout).toMatch(/open changes?\. Down for/u);
    expect(resumed.stdout).toContain(countText(before.length, 'finished step was not run again.', 'finished steps were not run again.'));
    const after = finished(root);
    for (const step of before) expect(after.filter(value => value === step)).toHaveLength(1);
    using ledger = new Ledger(join(root, 'state.db'), { outcomes: knownOutcomes });
    const events = ledger.events();
    const restarts = restartFacts(events);
    expect(restarts).toHaveLength(1);
    expect(restarts[0]?.at).toBe(events.find(event => event.kind === 'resumed')?.time);
    const markdown = await readFile(join(root, 'MORNING_REPORT.md'), 'utf8');
    expect(markdown).not.toContain('no restarts');
    expect(markdown).not.toContain('looked for crashes, and found none');
    const offset = object(events.find(event => event.kind === 'shift-started')?.data).utcOffsetMinutes;
    const killed = 'back at ' + clock(restarts[0]?.at ?? '', typeof offset === 'number' ? offset : undefined);
    expect(markdown).toContain(killed);
    const html = await readFile(join(root, 'morning-report.html'), 'utf8');
    expect(html).toContain('1 restart');
    expect(html).toContain(killed);
    expect(html).toContain('class="restart"');
    expect(html).not.toContain('no restarts');
    await assertComplete(cwd, resumed.stdout);
  });
}
