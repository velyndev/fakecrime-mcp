import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PORTS as EXTENSION_PORTS } from '../../extension/servers.js';
import { EXTENSION_ID, PORTS } from '../../src/fakecrime/bridge.js';
import { VERSION } from '../../src/version.js';

const folder = new URL('../../extension/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('manifest.json', folder), 'utf8'));

/** Chrome's own rule: the first 16 bytes of the SHA-256 of the public key, written in a to p. */
function idOf(key: string): string {
  const digest = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex');
  return [...digest.slice(0, 32)]
    .map((digit) => String.fromCharCode(97 + parseInt(digit, 16)))
    .join('');
}

describe('the manifest', () => {
  it('carries the key that gives the extension the id the server accepts', () => {
    expect(idOf(manifest.key)).toBe(EXTENSION_ID);
  });

  it('has the version of the package', () => {
    expect(manifest.version).toBe(VERSION);
  });

  it('asks for two permissions, the site and the ports of the server, and nothing else', () => {
    expect(manifest.permissions).toEqual(['alarms', 'scripting']);
    expect(manifest.host_permissions).toEqual([
      'https://fakecrime.bio/*',
      ...PORTS.map((port) => `http://127.0.0.1:${port}/*`),
    ]);
    expect(manifest.optional_permissions).toBeUndefined();
    expect(manifest.web_accessible_resources).toBeUndefined();
  });

  it('puts the content script on fakecrime.bio only', () => {
    expect(manifest.content_scripts).toEqual([
      { matches: ['https://fakecrime.bio/*'], js: ['content.js'], run_at: 'document_start' },
    ]);
  });

  it('names files that exist', () => {
    const named = [manifest.background.service_worker, ...manifest.content_scripts[0].js];

    expect(named.filter((name) => !existsSync(new URL(name, folder)))).toEqual([]);
  });
});

describe('the extension folder', () => {
  it('holds the manifest and scripts, with no page and no image', () => {
    expect(readdirSync(folder).sort()).toEqual([
      'allowlist.js',
      'content.js',
      'manifest.json',
      'protocol.js',
      'relay.js',
      'servers.js',
      'session.js',
      'worker.js',
    ]);
  });

  it('looks for servers on the ports the server listens on', () => {
    expect(EXTENSION_PORTS).toEqual(PORTS);
    expect(PORTS).toHaveLength(5);
  });
});
