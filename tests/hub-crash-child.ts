import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { rawOutput } from '../src/process/run-process.js';

const [mode, path, origin, root, commit, ready] = process.argv.slice(2);
if (!mode || !path || !origin || !root || !commit || !ready) throw new Error('Missing crash fixture arguments');

async function pause(): Promise<never> {
  await fs.writeFile(ready ?? '', 'ready');
  return new Promise<never>(() => { setInterval(() => undefined, 1000); });
}

if (mode === 'clone') {
  fs.rename = new Proxy(fs.rename, {
    apply(target, receiver, args: unknown[]) {
      if (String(args[1]) === path) return pause();
      return Reflect.apply(target, receiver, args) as ReturnType<typeof target>;
    },
  });
}
syncBuiltinESMExports();
const { Hub } = await import('../src/git/hub.js');
const hub = await Hub.open({ path, origin, redact: rawOutput });
if (mode === 'folder') {
  await fs.writeFile(ready, 'starting');
  await hub.folder(commit, { root, label: 'crashed' });
  await fs.writeFile(ready, 'finished');
}
