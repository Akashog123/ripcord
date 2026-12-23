import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { programVersions } from '../src/cli/program-versions.js';
import { program } from '../src/cli/program.js';
import { version } from '../src/version.js';
import { withDirectory } from './fixtures/repo.js';
vi.mock('../src/cli/program.js', () => ({ program: vi.fn() }));
afterEach(() => vi.resetAllMocks());
it('omits unreadable, malformed and invalid packages without losing readable versions', async () => {
  await withDirectory(async cwd => {
    for (const [name, contents] of [['good', '{"name":"@future-agi/good","version":"1.2.3"}'], ['torn', '{'],
      ['invalid', '{"name":"other","version":2}'], ['missing', null], ['directory', null]] as const) {
      await mkdir(join(cwd, name));
      if (contents !== null) await writeFile(join(cwd, name, 'package.json'), contents);
    }
    await mkdir(join(cwd, 'directory', 'package.json'));
    await writeFile(join(cwd, 'ordinary-file'), 'not a package');
    vi.mocked(program).mockRejectedValue(new Error('Git is unavailable'));
    expect(await programVersions(cwd, cwd, {})).toEqual({ ripcord: version, node: process.versions.node, commit: null, omega: { '@future-agi/good': '1.2.3' } });
    expect((await programVersions(cwd, join(cwd, 'absent'), {})).omega).toEqual({});
    expect((await programVersions(cwd, join(cwd, 'ordinary-file'), {})).omega).toEqual({});
  });
});
it.each([true, false])('reads actual installed package versions, not dependency ranges, with Git available: %s', async git => {
  await withDirectory(async cwd => {
    for (const name of ['omega-core', 'omega-sdk', 'omega-studio-protocol']) {
      await mkdir(join(cwd, name));
      await writeFile(join(cwd, name, 'package.json'), JSON.stringify({ name: `@future-agi/${name}`, version: '9.8.7' }));
    }
    if (git) vi.mocked(program).mockResolvedValue('a'.repeat(40) + '\n');
    else vi.mocked(program).mockRejectedValue(new Error('not a Git repository'));
    const versions = await programVersions(cwd, cwd, {});
    expect(versions).toEqual({ ripcord: version, node: process.versions.node, commit: git ? 'a'.repeat(40) : null,
      omega: { '@future-agi/omega-core': '9.8.7', '@future-agi/omega-sdk': '9.8.7', '@future-agi/omega-studio-protocol': '9.8.7' } });
    expect(program).toHaveBeenCalledWith('git', ['rev-parse', 'HEAD'], cwd, {});
  });
});
