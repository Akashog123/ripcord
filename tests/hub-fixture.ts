import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { expect } from 'vitest';
import { Hub } from '../src/git/hub.js';
import { rawOutput } from '../src/process/run-process.js';
import { repository, temporary } from './helpers.js';

export async function withHub<T>(action: (fixture: {
  path: string; origin: string; sha: string; root: string; hub: Hub;
}) => Promise<T>): Promise<T> {
  const path = await temporary();
  const outer = await repository(path);
  const index = await readFile(join(path, '.git', 'index'));
  const origin = join(path, 'origin');
  const { sha } = await repository(origin);
  const hub = await Hub.open({ path: join(path, 'hub.git'), origin, redact: rawOutput });
  await hub.recover();
  try { return await action({ path, origin, sha, hub, root: join(path, 'folders') }); }
  finally {
    expect(await outer.git.resolveCommit('HEAD')).toBe(outer.sha);
    expect(await outer.git.run(['diff', '--name-only', 'HEAD', '--'])).toBe('');
    expect(await readFile(join(path, '.git', 'index'))).toEqual(index);
  }
}
