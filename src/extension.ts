import { cpSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BUNDLED = fileURLToPath(new URL('../extension', import.meta.url));

/** A fixed place, because the browser keeps loading an unpacked extension from where it was added. */
export function defaultExtensionFolder(): string {
  return join(homedir(), 'fakecrime-mcp', 'extension');
}

/** Copies the extension to `folder`, over an earlier copy if there is one, and returns the path. */
export function copyExtension(folder: string): string {
  const target = resolve(folder);
  // The release puts its own extension folder where the copy goes by default.
  if (target === resolve(BUNDLED)) return target;
  if (existsSync(target) && readdirSync(target).length > 0 && !isCopy(target)) {
    throw new Error(
      `${target} holds other files. Name an empty folder, or one that holds a copy of the extension.`,
    );
  }
  cpSync(BUNDLED, target, { recursive: true });
  return target;
}

function isCopy(folder: string): boolean {
  const { name } = JSON.parse(readFileSync(join(BUNDLED, 'manifest.json'), 'utf8'));
  try {
    return JSON.parse(readFileSync(join(folder, 'manifest.json'), 'utf8')).name === name;
  } catch {
    return false;
  }
}
