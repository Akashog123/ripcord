import packageJson from '../package.json' with { type: 'json' };

export const version = packageJson.version;
export const productName = packageJson.name;
