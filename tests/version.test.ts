import { expect, test } from 'vitest';
import packageJson from '../package.json' with { type: 'json' };
import { productName, version } from '../src/version.js';

test('exports the version from package.json', () => {
  expect(version).toBe(packageJson.version);
  expect(productName).toBe('ripcord');
});
