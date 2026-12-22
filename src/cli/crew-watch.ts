import type { ChildProcess } from 'node:child_process';

export interface ChildEnd { code: number | null; signal: NodeJS.Signals | null; clean: number | null }
export interface WatchOptions { tickMs?: number; silenceTicks?: number; drainMs?: number }
export function watch(child: ChildProcess, shift: (id: string) => void, hung: () => void, options: WatchOptions = {}): Promise<ChildEnd> {
  return new Promise(resolve => {
    let clean: number | null = null, code: number | null = null, signal: NodeJS.Signals | null = null;
    let exited = false, disconnected = !child.connected, silent = 0, killed = false;
    let drain: ReturnType<typeof setTimeout> | undefined;
    const finish = (): void => {
      clearInterval(timer);
      clearTimeout(drain);
      child.removeListener('message', message);
      child.removeListener('exit', exit);
      child.removeListener('disconnect', disconnect);
      child.removeListener('error', error);
      resolve({ code, signal, clean: killed ? null : clean });
    };
    const message = (value: unknown): void => {
      if (value === null || typeof value !== 'object' || !('type' in value)) return;
      if (value.type === 'alive') silent = 0;
      if (value.type === 'shift' && 'id' in value && typeof value.id === 'string') shift(value.id);
      if (value.type === 'ended' && 'code' in value && typeof value.code === 'number'
        && Number.isInteger(value.code) && value.code >= 0 && value.code <= 255) clean = value.code;
    };
    const exit = (value: number | null, reason: NodeJS.Signals | null): void => {
      exited = true; code = value; signal = reason;
      if (disconnected) finish();
      else drain = setTimeout(finish, options.drainMs ?? 5000);
    };
    const disconnect = (): void => { disconnected = true; if (exited) finish(); };
    const error = (): void => { clean = null; finish(); };
    const timer = setInterval(() => {
      if (exited || killed) return;
      silent++;
      if (silent < (options.silenceTicks ?? 20)) return;
      killed = true;
      hung();
      child.kill('SIGKILL');
    }, options.tickMs ?? 30_000);
    child.on('message', message);
    child.once('exit', exit);
    child.once('disconnect', disconnect);
    child.once('error', error);
  });
}
