import type { Writable } from 'node:stream';

export function protectOutput(stream: Writable): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (!['EPIPE', 'EOF', 'ECONNRESET', 'ERR_STREAM_DESTROYED'].includes(error.code ?? '')) throw error;
    stream.write = () => true;
  });
}
