import { readFileSync } from 'node:fs';

const packageJson: unknown = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
if (packageJson === null || typeof packageJson !== 'object' || !('version' in packageJson)
  || typeof packageJson.version !== 'string' || !('name' in packageJson) || typeof packageJson.name !== 'string') {
  throw new Error('Package metadata is missing; rebuild Ripcord.');
}
export const version = packageJson.version;
export const productName = packageJson.name;
