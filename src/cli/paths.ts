import { join, resolve } from 'node:path';

export interface Locations { cwd: string; state: string; hub: string; target: string }
export function locations(cwd: string, env: NodeJS.ProcessEnv): Locations {
  return { cwd, state: join(cwd, '.ripcord'), hub: join(resolve(cwd, env.TARGET_REPO_PATH || 'target-workspace'), 'hub.git'),
    target: resolve(cwd, env.TARGET_FILE || 'ripcord.target.json') };
}
