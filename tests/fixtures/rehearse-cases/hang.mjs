import { test } from 'node:test';
import { spawn } from 'node:child_process';

void test('hang', async () => {
  spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', process.argv[1]], {
    shell: false, stdio: 'ignore', env: { SystemRoot: process.env.SystemRoot },
  });
  await new Promise(() => { setInterval(() => {}, 1000); });
});
