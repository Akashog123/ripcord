import { readdir } from 'node:fs/promises';
import { expect, test, vi } from 'vitest';
import { endProcessesUnder } from '../src/process/leftovers.js';
import { runSuite } from '../src/rehearse/suite.js';
import { target, withDirectory } from './fixtures/repo.js';

vi.mock('../src/process/leftovers.js', () => ({ endProcessesUnder: vi.fn() }));

const empty = { ended: [], survived: [], foreign: [] };

test.each([new Error('cancelled suite'), Object.freeze(new Error('frozen cancellation')), 'cancelled by caller'])(
  'the suite abort reason wins over a cleanup listing failure: %s', async reason => {
    await withDirectory(async root => {
      const controller = new AbortController();
      const listingError = new Error('Could not obtain a complete process listing: time over (60 seconds); exit code 1');
      vi.mocked(endProcessesUnder).mockImplementationOnce(() => {
        controller.abort(reason);
        return Promise.reject(listingError);
      });
      const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
      try {
        await expect(runSuite({ folder: root, target, files: [], signal: controller.signal })).rejects.toBe(reason);
        expect(warning).toHaveBeenCalledExactlyOnceWith(listingError, { code: 'RIPCORD_CLEANUP_FAILED' });
        expect(await readdir(root)).toEqual([]);
      } finally { warning.mockRestore(); }
    });
  });

test('a cleanup listing failure without an abort still rejects the suite', async () => {
  await withDirectory(async root => {
    const listingError = new Error('Could not obtain a complete process listing: output cut off; output cut off');
    vi.mocked(endProcessesUnder).mockRejectedValueOnce(listingError);
    const warning = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    try {
      await expect(runSuite({ folder: root, target, files: [] })).rejects.toBe(listingError);
      expect(warning).not.toHaveBeenCalled();
      expect(await readdir(root)).toEqual([]);
    } finally { warning.mockRestore(); }
  });
});

test('an abort during successful cleanup also retains the abort reason', async () => {
  await withDirectory(async root => {
    const controller = new AbortController();
    const reason = new Error('cancelled during cleanup');
    vi.mocked(endProcessesUnder).mockImplementationOnce(() => {
      controller.abort(reason);
      return Promise.resolve(empty);
    });
    await expect(runSuite({ folder: root, target, files: [], signal: controller.signal })).rejects.toBe(reason);
    expect(await readdir(root)).toEqual([]);
  });
});

test('cleanup survivors still make a non-aborted suite unavailable', async () => {
  await withDirectory(async root => {
    vi.mocked(endProcessesUnder).mockResolvedValueOnce({ ...empty, survived: [123] });
    await expect(runSuite({ folder: root, target, files: [] })).rejects.toThrow('Test processes could not be ended');
    expect(await readdir(root)).toEqual([]);
  });
});
