import { cp, mkdir, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @param {string} source @param {string} destination */
async function copyAssets(source, destination) {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(destination, entry.name);
    if (entry.isDirectory()) await copyAssets(from, to);
    else if (entry.isFile() && entry.name.endsWith('.mjs')) {
      await mkdir(dirname(to), { recursive: true });
      await cp(from, to);
    }
  }
}

await copyAssets(fileURLToPath(new URL('../src/', import.meta.url)), fileURLToPath(new URL('../dist/', import.meta.url)));
