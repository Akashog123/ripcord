import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
os.freemem = () => 1024 ** 3;
syncBuiltinESMExports();
process.env.TZ = 'Asia/Kolkata';
await import('./night-loader.ts');
const { readableNight } = await import('./readable-night.ts');
const root = await mkdtemp(join(process.cwd(), '.ripcord', 'log-'));
try {
  await writeFile(new URL('./pipeline-night.txt', import.meta.url), await readableNight(root));
} finally {
  await rm(root, { recursive: true, force: true });
}
