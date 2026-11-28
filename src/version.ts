import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export const VERSION = manifest.version;
export const USER_AGENT = `fakecrime-mcp/${VERSION}`;

// The package is run through npx, so there is no `fakecrime-mcp` command on the PATH to name.
// npm 12 and newer fetch a package from Git only when --allow-git permits it.
export const RUN_COMMAND = 'npx -y --allow-git=root github:velyndev/fakecrime-mcp';
