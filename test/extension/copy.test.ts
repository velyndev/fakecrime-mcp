import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUNDLED, copyExtension, defaultExtensionFolder } from '../../src/extension.js';

const bundled = new URL('../../extension/', import.meta.url);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'fakecrime-mcp-'));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('copyExtension', () => {
  it('copies every file of the bundled extension to a new folder and returns its path', () => {
    const target = join(dir, 'nested', 'extension');

    expect(copyExtension(target)).toBe(target);
    expect(readdirSync(target).sort()).toEqual(readdirSync(bundled).sort());
    expect(readFileSync(join(target, 'worker.js'), 'utf8')).toBe(
      readFileSync(new URL('worker.js', bundled), 'utf8'),
    );
  });

  it('copies into an empty folder that exists', () => {
    expect(copyExtension(dir)).toBe(dir);
    expect(readdirSync(dir)).toContain('manifest.json');
  });

  it('renews a copy that is there', () => {
    copyExtension(dir);
    writeFileSync(join(dir, 'worker.js'), '// an older worker');

    copyExtension(dir);

    expect(readFileSync(join(dir, 'worker.js'), 'utf8')).toBe(
      readFileSync(new URL('worker.js', bundled), 'utf8'),
    );
  });

  it('leaves the bundled extension alone when it is the folder named', () => {
    expect(copyExtension(BUNDLED)).toBe(BUNDLED);
    expect(readdirSync(BUNDLED).sort()).toEqual(readdirSync(bundled).sort());
  });

  it('refuses a folder that holds something else', () => {
    writeFileSync(join(dir, 'notes.txt'), 'keep me');
    writeFileSync(join(dir, 'manifest.json'), '{"name":"another extension"}');

    expect(() => copyExtension(dir)).toThrow(`${dir} holds other files.`);
    expect(readdirSync(dir).sort()).toEqual(['manifest.json', 'notes.txt']);
    expect(readFileSync(join(dir, 'manifest.json'), 'utf8')).toBe('{"name":"another extension"}');
  });
});

describe('defaultExtensionFolder', () => {
  it('is a visible folder in the home directory', () => {
    expect(defaultExtensionFolder()).toBe(join(homedir(), 'fakecrime-mcp', 'extension'));
  });
});
