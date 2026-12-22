import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { baseEnv, runProcess } from '../src/process/run-process.js';
import { createRedactor } from '../src/redact.js';
import { withDirectory } from './fixtures/repo.js';

it.each(['status', 'undo', 'drill', 'doctor', 'start', 'night'])('routes %s warnings at the real entry point without leaking secrets or forging lines', async command => {
  await withDirectory(async cwd => {
    const result = await runProcess({ command: process.execPath,
      args: ['--import', new URL('./fixtures/durable-loader.ts', import.meta.url).href,
        fileURLToPath(new URL('./fixtures/cli-warning.ts', import.meta.url)), command],
      cwd, env: { ...baseEnv(process.env), FIXTURE_TOKEN: 'fixture-secret' }, timeoutMs: 80_000, redact: createRedactor([]) });
    expect(result.spawnError).toBeUndefined();
    expect(result.timedOut).toBe(false);
    expect(result.exitCode).toBe(0);
    const message = 'Fixture warning: [redacted]\\u000anext line';
    const file = join(cwd, 'runs', 'night-shift.log');
    if (command === 'start' || command === 'night') {
      const contents = await readFile(file, 'utf8');
      expect(contents).toContain(message);
      expect(contents).not.toContain('fixture-secret');
      expect(result.stdout).toContain(message);
      expect(result.stderr).not.toContain('Fixture warning:');
    } else {
      expect(existsSync(file)).toBe(false);
      expect(result.stderr).toContain((command === 'drill' ? 'DRILL ' : '') + message + '\n');
      expect(result.stdout).not.toContain('Fixture warning:');
    }
    expect(result.stdout + result.stderr).not.toContain('fixture-secret');
  });
}, 90_000);
