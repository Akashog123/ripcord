import { rename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

// This copy of the foundation does not yet export finishClone.
export async function finishClone(source: string, destination: string): Promise<void> {
  const deadline = performance.now() + 10_000;
  for (;;) {
    try { await rename(source, destination); return; }
    catch (error) {
      const busy = error instanceof Error && 'code' in error
        && ['EPERM', 'EBUSY', 'EACCES'].includes(String(error.code));
      if (!busy || performance.now() >= deadline) throw error;
      await delay(25);
    }
  }
}
