import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
  version: string;
};

export const VERSION = manifest.version;
export const USER_AGENT = `fakecrime-mcp/${VERSION}`;

// The release is a folder that Node runs, so there is no `fakecrime-mcp` command on the PATH.
export const RUN_COMMAND = `node "${fileURLToPath(new URL('./cli.js', import.meta.url))}"`;
