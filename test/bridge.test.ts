import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import type { Socket } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { EXTENSION_ID, openBridge, type Bridge, type Message } from '../src/fakecrime/bridge.js';
import { NotConnectedError, UnavailableError } from '../src/fakecrime/errors.js';
import type { WireRequest } from '../src/fakecrime/transport.js';
import { freePorts } from './fixtures.js';

const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;
const MEBIBYTE = 1024 * 1024;

const REQUEST: WireRequest = {
  method: 'GET',
  path: '/api/session',
  headers: { Accept: 'application/json' },
  timeoutMs: 1_000,
};

type Request = Extract<Message, { type: 'request' }>;

function answerTo(request: Request, text = request.path): Message {
  return {
    type: 'response',
    id: request.id,
    status: 200,
    headers: { 'content-type': 'application/json' },
    url: `https://fakecrime.bio${request.path}`,
    text,
  };
}

let ports: number[];
let bridges: Bridge[];
let sockets: WebSocket[];

beforeEach(async () => {
  ports = await freePorts(5);
  bridges = [];
  sockets = [];
});

afterEach(async () => {
  for (const socket of sockets) socket.terminate();
  await Promise.all(bridges.map((bridge) => bridge.close()));
});

async function bridgeOn(from = ports, connectWaitMs?: number, peersMs?: number): Promise<Bridge> {
  const bridge = await openBridge(from, connectWaitMs, peersMs);
  bridges.push(bridge);
  return bridge;
}

/** Connects the way the extension does and hands every message from the server to `receive`. */
async function extensionOn(
  bridge: Bridge,
  receive: (message: Message, socket: WebSocket) => void = (message, socket) => {
    if (message.type === 'request') socket.send(JSON.stringify(answerTo(message)));
  },
  headers: { origin?: string } = { origin: EXTENSION_ORIGIN },
): Promise<WebSocket> {
  const socket = new WebSocket(`ws://127.0.0.1:${bridge.port}`, headers);
  sockets.push(socket);
  socket.on('message', (data) => receive(JSON.parse(String(data)) as Message, socket));
  await once(socket, 'open');
  return socket;
}

describe('listening', () => {
  it('takes the first free port of the range, and the next one for a second server', async () => {
    const first = await bridgeOn();
    const second = await bridgeOn();

    expect([first.port, second.port]).toEqual(ports.slice(0, 2));
  });

  it('fails with the range it tried when every port is taken', async () => {
    const two = ports.slice(0, 2);
    await bridgeOn(two);
    await bridgeOn(two);

    await expect(openBridge(two)).rejects.toThrow(
      `None of the ports ${two[0]} to ${two[1]} on 127.0.0.1 is free.`,
    );
  });
});

describe('other servers', () => {
  const PEERS_MS = 20;

  async function listsOn(bridge: Bridge): Promise<number[][]> {
    const lists: number[][] = [];
    await extensionOn(bridge, (message) => {
      if (message.type === 'servers') lists.push(message.ports);
    });
    return lists;
  }

  it('are named to a connected extension when they change, and only then', async () => {
    const first = await bridgeOn(ports, undefined, PEERS_MS);
    const second = await bridgeOn();
    const lists = await listsOn(first);

    await vi.waitFor(() => expect(lists).toEqual([[ports[1]]]));
    const third = await bridgeOn();
    await vi.waitFor(() => expect(lists.at(-1)).toEqual([ports[1], ports[2]]));
    await second.close();
    await vi.waitFor(() => expect(lists.at(-1)).toEqual([ports[2]]));
    await sleep(PEERS_MS * 5);

    expect(lists).toEqual([[ports[1]], [ports[1], ports[2]], [ports[2]]]);
    expect(third.port).toBe(ports[2]);
  });

  it('are not mentioned while there are none', async () => {
    const bridge = await bridgeOn(ports, undefined, PEERS_MS);
    const lists = await listsOn(bridge);

    await sleep(PEERS_MS * 5);

    expect(lists).toEqual([]);
  });
});

describe('a server above a port that has become free', () => {
  it('moves down to it when a request finds no extension, and is served there', async () => {
    const lower = await bridgeOn();
    const upper = await bridgeOn();
    await lower.close();

    const pending = upper.transport(REQUEST);
    while (upper.port !== ports[0]) await sleep(5);
    await extensionOn(upper);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect((await bridgeOn()).port).toBe(ports[1]);
  });

  it('gives the extension its time again after the move', async () => {
    const lower = await bridgeOn();
    const upper = await bridgeOn(ports, 150);
    await sleep(200);
    await expect(upper.transport(REQUEST)).rejects.toBeInstanceOf(NotConnectedError);
    await lower.close();

    const pending = upper.transport(REQUEST);
    await sleep(50);
    await extensionOn(upper);

    await expect(pending).resolves.toMatchObject({ status: 200 });
    expect(upper.port).toBe(ports[0]);
  });

  it('stays where it is while an extension is connected', async () => {
    const lower = await bridgeOn();
    const upper = await bridgeOn();
    await extensionOn(upper);
    await lower.close();

    await upper.transport(REQUEST);

    expect(upper.port).toBe(ports[1]);
  });

  it('stays where it is while every port below is taken', async () => {
    await bridgeOn();
    const upper = await bridgeOn(ports, 50);

    await expect(upper.transport(REQUEST)).rejects.toBeInstanceOf(NotConnectedError);

    expect(upper.port).toBe(ports[1]);
  });

  it('moves once for requests that arrive together', async () => {
    const lowest = await bridgeOn();
    const middle = await bridgeOn();
    const upper = await bridgeOn(ports, 100);
    await lowest.close();
    await middle.close();

    await Promise.allSettled([upper.transport(REQUEST), upper.transport(REQUEST)]);

    expect(upper.port).toBe(ports[0]);
    expect((await bridgeOn()).port).toBe(ports[1]);
  });
});

describe('the handshake', () => {
  it("accepts the extension's origin", async () => {
    const bridge = await bridgeOn();
    await extensionOn(bridge);

    await expect(bridge.connected()).resolves.toBeUndefined();
  });

  it.each([
    ['a web page', { origin: 'https://fakecrime.bio' }],
    ['a page on this computer', { origin: 'http://127.0.0.1:3000' }],
    ['another extension', { origin: 'chrome-extension://abcdefghijklmnopabcdefghijklmnop' }],
    ['a caller that names no origin', {}],
  ])('refuses %s', async (_name, headers) => {
    const bridge = await bridgeOn(ports, 50);

    await expect(extensionOn(bridge, undefined, headers)).rejects.toThrow(
      'Unexpected server response: 401',
    );
    await expect(bridge.connected()).rejects.toBeInstanceOf(NotConnectedError);
  });
});

describe('a request', () => {
  it('goes to the extension as described and comes back with its answer', async () => {
    const bridge = await bridgeOn();
    const received: Message[] = [];
    await extensionOn(bridge, (message, socket) => {
      received.push(message);
      socket.send(JSON.stringify({ type: 'keepalive' }));
      if (message.type === 'request') socket.send(JSON.stringify(answerTo(message, '{"ok":1}')));
    });

    const response = await bridge.transport({
      method: 'PATCH',
      path: '/api/bio/profile',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{"location":"Attic"}',
      timeoutMs: 1_000,
    });

    expect(response).toEqual({
      status: 200,
      headers: { 'content-type': 'application/json' },
      url: 'https://fakecrime.bio/api/bio/profile',
      text: '{"ok":1}',
    });
    expect(received).toEqual([
      {
        type: 'request',
        id: expect.any(String),
        method: 'PATCH',
        path: '/api/bio/profile',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: '{"location":"Attic"}',
      },
    ]);
  });

  it('is matched to its answer by id when several are under way', async () => {
    const bridge = await bridgeOn();
    const waiting: Request[] = [];
    await extensionOn(bridge, (message, socket) => {
      if (message.type !== 'request') return;
      waiting.push(message);
      if (waiting.length < 3) return;
      for (const request of waiting.reverse()) socket.send(JSON.stringify(answerTo(request)));
    });

    const paths = ['/api/bio/links', '/api/bio/tags', '/api/bio/music'];
    const responses = await Promise.all(
      paths.map((path) => bridge.transport({ ...REQUEST, path })),
    );

    expect(waiting.map((request) => request.path).reverse()).toEqual(paths);
    expect(new Set(waiting.map((request) => request.id)).size).toBe(3);
    expect(responses.map((response) => response.text)).toEqual(paths);
  });

  it('is answered in order when one follows the other', async () => {
    const bridge = await bridgeOn();
    await extensionOn(bridge);

    for (const path of ['/api/bio/links', '/api/bio/tags', '/api/bio/music']) {
      await expect(bridge.transport({ ...REQUEST, path })).resolves.toMatchObject({ text: path });
    }
  });

  it('fails with what the extension reports', async () => {
    const bridge = await bridgeOn();
    const refusal = 'The fakecrime-mcp extension refused GET /api/account: not on its list.';
    await extensionOn(bridge, ({ type, ...message }, socket) => {
      if (type === 'request')
        socket.send(JSON.stringify({ ...message, type: 'error', message: refusal }));
    });

    const error = await bridge.transport(REQUEST).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toBe(refusal);
  });

  it('times out when the extension has it and no answer comes', async () => {
    const bridge = await bridgeOn();
    await extensionOn(bridge, () => undefined);

    const error = await bridge
      .transport({ ...REQUEST, timeoutMs: 50 })
      .catch((caught: unknown) => caught);

    expect((error as Error).name).toBe('TimeoutError');
  });

  it('fails when the extension disconnects before it answers', async () => {
    const bridge = await bridgeOn();
    await extensionOn(bridge, (_message, socket) => socket.terminate());

    const error = await bridge.transport(REQUEST).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as Error).message).toBe(
      'The browser extension disconnected before fakecrime.bio answered. A change may still ' +
        'have gone through, so check the page before sending it again.',
    );
  });

  it('goes to the extension that has been connected longest', async () => {
    const bridge = await bridgeOn();
    const answering = (text: string) => (message: Message, socket: WebSocket) => {
      if (message.type === 'request') socket.send(JSON.stringify(answerTo(message, text)));
    };
    const first = await extensionOn(bridge, answering('first'));
    await extensionOn(bridge, answering('second'));

    await expect(bridge.transport(REQUEST)).resolves.toMatchObject({ text: 'first' });

    first.close();
    await once(first, 'close');
    await sleep(20);
    await expect(bridge.transport(REQUEST)).resolves.toMatchObject({ text: 'second' });
  });
});

describe('a peer that does not keep to the protocol', () => {
  const answered = (fields: object) => (request: Request) =>
    JSON.stringify({ ...answerTo(request), ...fields });

  it.each<[string, (request: Request) => string | Buffer]>([
    ['text that is not JSON', () => 'not json'],
    ['JSON of another shape', () => 'null'],
    ['binary data', () => Buffer.from([1, 2, 3])],
    ['a type the protocol does not know', answered({ type: 'done' })],
    [
      'a message only the server sends',
      ({ id }) => JSON.stringify({ type: 'chunk', id, data: '' }),
    ],
    ['an answer without a status', answered({ status: undefined })],
    ['an answer whose text is not text', answered({ text: { ok: 1 } })],
    ['an answer with a header that is not text', answered({ headers: { 'retry-after': 30 } })],
    ['an error without a message', ({ id }) => JSON.stringify({ type: 'error', id })],
    ['an ack without an id', () => JSON.stringify({ type: 'ack' })],
  ])('is cut off for %s, and its request fails as not connected', async (_name, reply) => {
    const bridge = await bridgeOn(ports, 1_000);
    const peer = await extensionOn(bridge, (message, socket) => {
      if (message.type === 'request') socket.send(reply(message));
    });

    await expect(bridge.transport(REQUEST)).rejects.toBeInstanceOf(NotConnectedError);
    await once(peer, 'close');

    await extensionOn(bridge);
    await expect(bridge.transport(REQUEST)).resolves.toMatchObject({ status: 200 });
  });

  it('is cut off for a frame that breaks the WebSocket protocol', async () => {
    const bridge = await bridgeOn(ports, 1_000);
    const reservedOpcode = Buffer.from([0x83, 0x80, 0, 0, 0, 0]);
    const peer = await extensionOn(bridge, (_message, socket) => {
      (socket as unknown as { _socket: Socket })._socket.write(reservedOpcode);
    });

    await expect(bridge.transport(REQUEST)).rejects.toBeInstanceOf(NotConnectedError);
    await once(peer, 'close');

    await extensionOn(bridge);
    await expect(bridge.transport(REQUEST)).resolves.toMatchObject({ status: 200 });
  });

  it('is cut off even when no request is waiting', async () => {
    const bridge = await bridgeOn(ports, 1_000);
    const peer = await extensionOn(bridge);

    peer.send('{"type":"response"}');
    await once(peer, 'close');

    await extensionOn(bridge);
    await expect(bridge.transport(REQUEST)).resolves.toMatchObject({ status: 200 });
  });
});

describe('without an extension', () => {
  it('a request waits for one to connect', async () => {
    const bridge = await bridgeOn();
    const pending = bridge.transport(REQUEST);

    await sleep(50);
    await extensionOn(bridge);

    await expect(pending).resolves.toMatchObject({ status: 200, text: '/api/session' });
  });

  it('a request fails when none connects in time, and later ones fail at once', async () => {
    const bridge = await bridgeOn(ports, 100);

    const started = Date.now();
    await expect(bridge.transport(REQUEST)).rejects.toBeInstanceOf(NotConnectedError);
    expect(Date.now() - started).toBeGreaterThanOrEqual(90);

    const again = Date.now();
    await expect(bridge.transport(REQUEST)).rejects.toBeInstanceOf(NotConnectedError);
    expect(Date.now() - again).toBeLessThan(50);
  });

  it('the wait starts over when the extension leaves', async () => {
    const bridge = await bridgeOn(ports, 200);
    const extension = await extensionOn(bridge);
    await sleep(250);
    extension.close();
    await once(extension, 'close');
    await sleep(20);

    const pending = bridge.transport(REQUEST);
    await sleep(50);
    await extensionOn(bridge);

    await expect(pending).resolves.toMatchObject({ status: 200 });
  });
});

describe('an upload', () => {
  it('describes the form and sends the bytes of its files in chunks of at most 1 MiB', async () => {
    const bridge = await bridgeOn();
    const audio = randomBytes(2.5 * MEBIBYTE);
    const cover = randomBytes(300);
    const form = new FormData();
    form.append('name', 'Mondlicht, 月光');
    form.append('audio', new Blob([audio], { type: 'audio/mpeg' }), 'track.mp3');
    form.append('cover', new Blob([cover], { type: 'image/png' }), 'cover.png');

    let request: Request | undefined;
    const chunks: Buffer[] = [];
    let unconfirmed = 0;
    await extensionOn(bridge, async (message, socket) => {
      if (message.type === 'request') request = message;
      if (message.type !== 'chunk' || !request) return;
      unconfirmed += 1;
      expect(unconfirmed).toBe(1);
      chunks.push(Buffer.from(message.data, 'base64'));
      await sleep(5);
      unconfirmed -= 1;
      socket.send(JSON.stringify({ type: 'ack', id: message.id }));
      if (Buffer.concat(chunks).length === audio.length + cover.length) {
        socket.send(JSON.stringify(answerTo(request)));
      }
    });

    await bridge.transport({
      method: 'POST',
      path: '/api/bio/music',
      headers: { Accept: 'application/json' },
      body: form,
      timeoutMs: 5_000,
    });

    expect(request).toEqual({
      type: 'request',
      id: expect.any(String),
      method: 'POST',
      path: '/api/bio/music',
      headers: { Accept: 'application/json' },
      form: [
        { name: 'name', value: 'Mondlicht, 月光' },
        { name: 'audio', filename: 'track.mp3', type: 'audio/mpeg', size: audio.length },
        { name: 'cover', filename: 'cover.png', type: 'image/png', size: cover.length },
      ],
    });
    expect(chunks.map((chunk) => chunk.length)).toEqual([MEBIBYTE, MEBIBYTE, MEBIBYTE / 2, 300]);
    expect(Buffer.concat(chunks).equals(Buffer.concat([audio, cover]))).toBe(true);
  });

  it('sends a form without files as its description alone', async () => {
    const bridge = await bridgeOn();
    const received: Message[] = [];
    await extensionOn(bridge, (message, socket) => {
      received.push(message);
      if (message.type === 'request') socket.send(JSON.stringify(answerTo(message)));
    });
    const form = new FormData();
    form.append('type', 'URL');

    await bridge.transport({ ...REQUEST, method: 'POST', path: '/api/bio/links', body: form });

    expect(received).toHaveLength(1);
    expect(received[0]).toMatchObject({ form: [{ name: 'type', value: 'URL' }] });
  });

  it('stops sending chunks when the extension answers the request with an error', async () => {
    const bridge = await bridgeOn();
    const received: Message[] = [];
    await extensionOn(bridge, (message, socket) => {
      received.push(message);
      if (message.type !== 'request') return;
      socket.send(JSON.stringify({ type: 'error', id: message.id, message: 'Refused.' }));
    });
    const form = new FormData();
    form.append('file', new Blob([randomBytes(3 * MEBIBYTE)]), 'clip.mp4');

    await expect(
      bridge.transport({ ...REQUEST, method: 'POST', path: '/api/imagehost/upload', body: form }),
    ).rejects.toThrow('Refused.');
    await sleep(50);

    expect(received.filter((message) => message.type === 'chunk').length).toBeLessThanOrEqual(1);
  });
});
