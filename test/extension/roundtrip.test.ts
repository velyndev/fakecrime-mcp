import { randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { createRelay } from '../../extension/relay.js';
import { createServers } from '../../extension/servers.js';
import { EXTENSION_ID, openBridge, type Bridge } from '../../src/fakecrime/bridge.js';
import { FakecrimeClient } from '../../src/fakecrime/client.js';
import {
  EdgeBlockedError,
  NotLoggedInError,
  UnavailableError,
} from '../../src/fakecrime/errors.js';
import { flightPage, freePorts, sampleBio } from '../fixtures.js';
import { fetched, openPage } from './page.js';

type Fetch = (url: URL, init: RequestInit) => Promise<Response>;

function asExtension(url: string): WebSocket {
  const socket = new WebSocket(url, { origin: `chrome-extension://${EXTENSION_ID}` });
  socket.on('error', () => undefined);
  return socket;
}

let bridge: Bridge;

afterEach(async () => {
  vi.unstubAllGlobals();
  await bridge.close();
});

/**
 * The server's bridge and the extension's own modules, joined by a real socket. Only the browser
 * is a stand-in: one tab that is always ready, and `fetch` in its page.
 */
async function clientThroughExtension(fetch: Fetch): Promise<FakecrimeClient> {
  const ports = await freePorts(5);
  bridge = await openBridge(ports);
  const page = await openPage(fetch);
  const relay = createRelay({
    ready: async () => 1,
    send: (_tab: number, message: unknown) => page.send(message),
  });
  createServers({ ports, open: asExtension, answer: relay, changed: () => undefined }).look();
  await bridge.connected();
  return new FakecrimeClient(bridge.transport);
}

describe('a worker that starts fresh', () => {
  it('finds the server that is left when the one on the port below it has quit', async () => {
    const ports = await freePorts(5);
    const lower = await openBridge(ports);
    bridge = await openBridge(ports);
    await lower.close();
    const worker = createServers({
      ports,
      open: asExtension,
      answer: async () => undefined,
      changed: () => undefined,
    });

    let found = false;
    void bridge.connected().then(() => (found = true));
    for (let looks = 0; !found && looks < 100; looks++) {
      worker.look();
      await sleep(10);
    }

    expect(found).toBe(true);
    expect(bridge.port).toBe(ports[0]);
  });
});

describe('the server and the extension together', () => {
  it('read a page through the tab', async () => {
    const fetch = vi.fn<Fetch>(async () =>
      fetched(flightPage({ defaults: sampleBio }), {
        url: 'https://fakecrime.bio/bio/customization?_rsc',
        headers: { 'content-type': 'text/x-component' },
      }),
    );
    const client = await clientThroughExtension(fetch);

    await expect(client.bio()).resolves.toEqual(sampleBio);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      new URL('https://fakecrime.bio/bio/customization?_rsc'),
      {
        method: 'GET',
        headers: { Accept: 'text/x-component', RSC: '1' },
        body: undefined,
        credentials: 'same-origin',
      },
    );
  });

  it('upload a form whose file is larger than one chunk, byte for byte', async () => {
    const audio = randomBytes(2.2 * 1024 * 1024);
    const fetch = vi.fn<Fetch>(async () =>
      fetched('{"code":"ok","message":"Done.","data":{"id":31}}', {
        url: 'https://fakecrime.bio/api/bio/music',
        headers: { 'content-type': 'application/json' },
      }),
    );
    const client = await clientThroughExtension(fetch);
    const form = new FormData();
    form.append('name', 'Porch Light');
    form.append('audio', new Blob([audio], { type: 'audio/mpeg' }), 'porch.mp3');

    await expect(client.send('POST', '/api/bio/music', { form })).resolves.toEqual({ id: 31 });

    const [url, init] = fetch.mock.calls[0] ?? [];
    const sent = init?.body as FormData;
    const file = sent.get('audio') as File;
    expect(url?.href).toBe('https://fakecrime.bio/api/bio/music');
    expect(init).toMatchObject({ method: 'POST', headers: { Accept: 'application/json' } });
    expect(sent.get('name')).toBe('Porch Light');
    expect([file.name, file.type, file.size]).toEqual(['porch.mp3', 'audio/mpeg', audio.length]);
    expect(Buffer.from(await file.arrayBuffer()).equals(audio)).toBe(true);
  });

  it('refuse a request that is off the allowlist before anything is fetched', async () => {
    const fetch = vi.fn<Fetch>();
    const client = await clientThroughExtension(fetch);

    const error = await client
      .send('PATCH', '/api/account/email', { json: { email: 'moth@lamp.example' } })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toBe(
      'The fakecrime-mcp extension refused PATCH /api/account/email: it reaches the bio and ' +
        'image host routes of fakecrime.bio only.',
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('report a browser that the site sent to its login page as signed out', async () => {
    const client = await clientThroughExtension(async () =>
      fetched(flightPage({}), {
        url: 'https://fakecrime.bio/login?redirect=%2Fbio%2Fcustomization',
        headers: { 'content-type': 'text/x-component' },
      }),
    );

    await expect(client.bio()).rejects.toBeInstanceOf(NotLoggedInError);
  });

  it('report a browser check, which needs the header that names it', async () => {
    const client = await clientThroughExtension(async () =>
      fetched('<html>Just a moment...</html>', {
        status: 403,
        url: 'https://fakecrime.bio/api/session',
        headers: { 'content-type': 'text/html; charset=UTF-8', 'cf-mitigated': 'challenge' },
      }),
    );

    const error = await client.session().catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EdgeBlockedError);
    expect((error as Error).message).toContain('complete the check there');
  });
});
