import { GitOutputLimitError, type Git } from './git.js';

export async function ignoredPaths(git: Git, index: string): Promise<{ ignored: string[]; ignoredComplete: boolean }> {
  try {
    const output = await git.run(['ls-files', '--others', '--ignored', '--exclude-standard', '--directory', '-z'], { index });
    return { ignored: output.split('\0').filter(Boolean), ignoredComplete: true };
  } catch (error) {
    if (!(error instanceof GitOutputLimitError)) throw error;
    return { ignored: [], ignoredComplete: false };
  }
}
