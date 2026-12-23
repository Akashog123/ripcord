import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { failureReason } from '../src/cli/night-errors.js';
import { nightLog, presentLog } from '../src/cli/night-log.js';
import { locations } from '../src/cli/paths.js';
import { localTime } from '../src/cli/presentation.js';
import { terminal } from './fixtures/cli-world.js';
import { withDirectory } from './fixtures/repo.js';

it('reads only ERROR lines since the first crew start, including its first second', async () => {
  await withDirectory(async cwd => {
    const paths = locations(cwd, {}), since = Date.parse('2026-12-22T06:27:53.700Z');
    expect(failureReason(paths, since)).toBe('');
    await mkdir(join(cwd, 'runs'));
    const file = join(cwd, 'runs', 'night-shift.log');
    await writeFile(file, '2026-12-21T11:57:53+05:30 ERROR    yesterday\n2026-12-22T11:57:52+05:30 ERROR    before crew\n');
    expect(failureReason(paths, since)).toBe('');
    await writeFile(file, '2026-12-22T11:57:53+05:30 ERROR    first failure\n2026-12-22T12:00:00+05:30 WARN     not an error\n');
    expect(failureReason(paths, since)).toBe(' Last error: first failure');
    await writeFile(file, '2026-12-22T11:57:53+05:30 ERROR    first failure\n2026-12-22T12:00:00+05:30 ERROR    last failure\n');
    expect(failureReason(paths, since)).toBe(' Last error: last failure');
  });
});

it('shortens a real log timestamp only on the screen', async () => {
  await withDirectory(async cwd => {
    const time = '2026-12-22T11:57:53+05:30', line = `${time} ERROR    message`;
    expect(presentLog(line)).toBe(`${localTime(time)} ERROR    message`);
    const io = terminal(), log = nightLog(locations(cwd, {}), {}, io.output);
    log.appendLine(line);
    expect(io.lines).toEqual([`${localTime(time)} ERROR    message`]);
    expect(await readFile(log.file, 'utf8')).toBe(line + '\n');
  });
});
