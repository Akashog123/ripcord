import { open, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { createEvidence } from '../src/pipeline/tools.js';
import { withDirectory } from './fixtures/repo.js';

vi.mock('node:fs/promises', async original => {
  const fs = await original<typeof import('node:fs/promises')>();
  return { ...fs, open: vi.fn(fs.open), rename: vi.fn(fs.rename) };
});

it('syncs and closes evidence before renaming, and keeps the old file if syncing fails', async () => {
  await withDirectory(async root => {
    const fs = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
    const order: string[] = [];
    let fail = false;
    vi.mocked(open).mockImplementation(async (...args) => {
      const handle = await fs.open(...args);
      const sync = handle.sync.bind(handle), close = handle.close.bind(handle);
      vi.spyOn(handle, 'sync').mockImplementation(async () => {
        order.push('sync');
        if (fail) throw new Error('Sync failed');
        await sync();
      });
      vi.spyOn(handle, 'close').mockImplementation(async () => { order.push('close'); await close(); });
      return handle;
    });
    vi.mocked(rename).mockImplementation(async (...args) => { order.push('rename'); await fs.rename(...args); });
    try {
      const evidence = createEvidence(join(root, 'evidence'));
      const path = 'shift/change/facts.json';
      await evidence.write(path, { original: true });
      expect(order).toEqual(['sync', 'close', 'rename']);
      order.length = 0; fail = true;
      await expect(evidence.write(path, { replaced: true })).rejects.toThrow('Sync failed');
      expect(order).toEqual(['sync', 'close']);
      expect(await evidence.read(path)).toEqual({ original: true });
      expect(await fs.readdir(join(root, 'evidence/shift/change'))).toEqual(['facts.json']);
    } finally { vi.mocked(open).mockImplementation(fs.open); vi.mocked(rename).mockImplementation(fs.rename); }
  });
});
