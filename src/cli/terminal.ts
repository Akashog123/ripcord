import { createInterface } from 'node:readline/promises';
import { createRedactor } from '../redact.js';

export interface Terminal {
  write(text: string): void;
  interactive: boolean;
  question(prompt: string): Promise<string>;
}

export function terminalText(text: string): string {
  return text.replaceAll(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, character => {
    const code = character.codePointAt(0) ?? 0;
    return `\\u${code.toString(16).padStart(4, '0')}`;
  });
}

export function outputRedactor(env: NodeJS.ProcessEnv, programOutput = false): (text: string) => string {
  const secrets = Object.entries(env).filter(([name]) => /TOKEN|KEY|SECRET|PASSWORD|WEBHOOK/iu.test(name))
    .map(([, value]) => value ?? '').filter(Boolean);
  const redact = createRedactor(secrets);
  return text => {
    const clean = redact(text);
    return programOutput ? clean.replaceAll(/\b[A-Z\d.!#$%&'*+/=?^_`{|}~-]+@[A-Z\d](?:[A-Z\d.-]*[A-Z\d])?\.[A-Z]{2,}\b/giu, '[email]') : clean;
  };
}
export function createTerminal(env: NodeJS.ProcessEnv): Terminal {
  const redact = outputRedactor(env);
  const clean = (text: string): string => terminalText(redact(text));
  return {
    interactive: process.stdin.isTTY && process.stdout.isTTY,
    write(text) { for (const line of text.split('\n')) process.stdout.write(clean(line) + '\n'); },
    async question(prompt) {
      const reader = createInterface({ input: process.stdin, output: process.stdout });
      try { return await reader.question(clean(prompt)); }
      finally { reader.close(); }
    },
  };
}

export class CommandError extends Error {
  readonly exitCode: number;
  constructor(message: string, exitCode = 1) { super(message); this.exitCode = exitCode; }
}
