interface WaitingSuite { start(): Promise<void> }

function queueError(error: unknown, message: string): Error {
  return error instanceof Error ? error : new Error(message, { cause: error });
}

export class SuiteQueue {
  private width = 1;
  private active = 0;
  private scheduled = false;
  private readonly waiting: WaitingSuite[] = [];

  widen(width: number): void {
    if (!Number.isSafeInteger(width) || width < 1) throw new RangeError('Invalid suite queue width');
    this.width = Math.max(this.width, width);
    this.schedule();
  }

  private schedule(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      while (this.active < this.width) {
        const entry = this.waiting.shift();
        if (!entry) return;
        void entry.start();
      }
    });
  }

  run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    try { signal?.throwIfAborted(); }
    catch (error) { return Promise.reject(queueError(error, 'Suite cancelled')); }
    return new Promise<T>((resolve, reject) => {
      let started = false;
      const abort = (): void => {
        if (started) return;
        this.waiting.splice(this.waiting.indexOf(entry), 1);
        signal?.removeEventListener('abort', abort);
        reject(queueError(signal?.reason, 'Suite cancelled'));
        this.schedule();
      };
      const entry: WaitingSuite = { start: async () => {
        started = true;
        this.active++;
        signal?.removeEventListener('abort', abort);
        const running = (async () => operation())();
        // The caller receives the original reason, which need not be an Error.
        resolve(running);
        await Promise.allSettled([running]);
        this.active--;
        this.schedule();
      } };
      this.waiting.push(entry);
      signal?.addEventListener('abort', abort, { once: true });
      this.schedule();
    });
  }
}

export const suiteQueue = new SuiteQueue();
