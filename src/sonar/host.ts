export const sonarCloudHosts = Object.freeze([
  'https://sonarcloud.io', 'https://sonarqube.us', 'https://sonarqube.au',
] as const);

export function resolveSonarHost(environment: string | undefined, target: string | undefined): string {
  return environment ?? target ?? sonarCloudHosts[0];
}
