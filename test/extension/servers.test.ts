import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { createServers } from '../../extension/servers.js';
import { freePorts } from '../fixtures.js';

const REQUEST = '{"type":"request","id":"a1","method":"GET","path":"/api/session","headers":{}}';

let ports: number[];
let listening: WebSocketServer[];
let opened: WebSocket[];
let clock: number;

beforeEach(async () => {
  ports = await freePorts(5);
  listening = [];
  opened = [];
  clock = 0;
});

afterEach(() => {
  for (const socket of opened) socket.terminate();
  for (const server of listening) stop(server);
});

/** A server on one port of the range that records what the extension sends it. */
async function serverOn(port: number) {
  const server = new WebSocketServer({ host: '127.0.0.1', port });
  const received: unknown[] = [];
  server.on('connection', (socket) =>
    socket.on('message', (data) => received.push(JSON.parse(String(data)))),
  );
  listening.push(server);
  await once(server, 'listening');
  return { server, received };
}

function stop(server: WebSocketServer): void {
  for (const socket of server.clients) socket.terminate();
  server.close();
}

function extension(answer: (message: unknown) => Promise<unknown> = async () => undefined) {
  const changed = vi.fn();
  const servers = createServers({
    ports,
    open: (url: string) => {
      const socket = new WebSocket(url);
      // Unlike the browser's socket, this one throws when a failed connection has no listener.
      socket.on('error', () => undefined);
      opened.push(socket);
      return socket;
    },
    answer,
    changed,
    now: () => clock,
  });
  return { servers, changed };
}

/** Has every extension connected to `server` hear that servers listen on `listed`. */
function tell(server: WebSocketServer, listed: unknown[]): void {
  for (const socket of server.clients)
    socket.send(JSON.stringify({ type: 'servers', ports: listed }));
}

/** Connects to the server on the lowest port, which names the one on the next port. */
async function connectBoth(servers: { look: () => void }) {
  const [first, second] = [await serverOn(ports[0]!), await serverOn(ports[1]!)];
  await look(servers);
  tell(first.server, [ports[1]]);
  await vi.waitFor(() => expect(connectionsTo(second.server)).toBe(1));
  return [first, second] as const;
}

const address = (port: number | undefined) => `ws://127.0.0.1:${port}/`;
const connectionsTo = (server: WebSocketServer) => server.clients.size;

/** One look, and the time its attempt takes to connect or to fail. */
async function look(servers: { look: () => void }): Promise<void> {
  servers.look();
  await vi.waitFor(() =>
    expect(opened.every((socket) => socket.readyState !== WebSocket.CONNECTING)).toBe(true),
  );
}

describe('looking for servers', () => {
  it('tries only the lowest port while nothing is connected, waiting longer after each miss', async () => {
    await serverOn(ports[2]!);
    const { servers } = extension();
    const tries: number[] = [];

    for (const step of [0, 1_000, 4_000, 5_000, 5_000, 10_000, 20_000, 25_000, 25_000]) {
      clock += step;
      const before = opened.length;
      await look(servers);
      if (opened.length > before) tries.push(clock);
    }

    expect(tries).toEqual([0, 5_000, 15_000, 45_000, 70_000, 95_000]);
    expect(new Set(opened.map((socket) => socket.url))).toEqual(new Set([address(ports[0])]));
    expect(servers.isConnected()).toBe(false);
  });

  it('starts no second attempt while one is under way', () => {
    const { servers } = extension();

    servers.look();
    servers.look();
    servers.look();

    expect(opened).toHaveLength(1);
  });

  it('tries no other port while a server is connected', async () => {
    const first = await serverOn(ports[0]!);
    await serverOn(ports[1]!);
    const { servers, changed } = extension();
    expect(servers.isConnected()).toBe(false);

    await look(servers);
    expect(servers.isConnected()).toBe(true);
    expect(changed).toHaveBeenCalled();

    for (let attempt = 0; attempt < 3; attempt++) {
      clock += 60_000;
      await look(servers);
    }
    expect(opened.map((socket) => socket.url)).toEqual([address(ports[0])]);
    expect(connectionsTo(first.server)).toBe(1);
  });

  it('connects to the servers a connected server names, once each', async () => {
    const [first, second, third] = [
      await serverOn(ports[0]!),
      await serverOn(ports[1]!),
      await serverOn(ports[3]!),
    ];
    const { servers } = extension();
    await look(servers);

    tell(first.server, [ports[1], ports[3]]);
    await vi.waitFor(() => expect(connectionsTo(third.server)).toBe(1));
    tell(first.server, [ports[1], ports[3]]);
    await sleep(50);

    expect(connectionsTo(second.server)).toBe(1);
    expect(connectionsTo(third.server)).toBe(1);
    expect(opened.map((socket) => socket.url)).toEqual([ports[0], ports[1], ports[3]].map(address));
  });

  it('ignores a port outside its range that a server names', async () => {
    const { server } = await serverOn(ports[0]!);
    const outside = (await freePorts(1))[0]!;
    const { servers } = extension();
    await look(servers);

    tell(server, [outside]);
    await sleep(50);

    expect(opened.map((socket) => socket.url)).toEqual([address(ports[0])]);
  });

  it('finds a server that has started since the last look, once the wait is over', async () => {
    const { servers } = extension();
    await look(servers);
    expect(servers.isConnected()).toBe(false);

    const { server } = await serverOn(ports[0]!);
    await look(servers);
    expect(connectionsTo(server)).toBe(0);

    clock += 5_000;
    await look(servers);
    await vi.waitFor(() => expect(connectionsTo(server)).toBe(1));
    expect(servers.isConnected()).toBe(true);
  });

  it('waits the shortest time again after it has found a server', async () => {
    const { servers } = extension();
    for (const step of [0, 5_000, 10_000]) {
      clock += step;
      await look(servers);
    }
    const { server } = await serverOn(ports[0]!);
    clock += 20_000;
    await look(servers);
    await vi.waitFor(() => expect(connectionsTo(server)).toBe(1));

    stop(server);
    await vi.waitFor(() => expect(servers.isConnected()).toBe(false));
    await look(servers);
    const tries = opened.length;
    clock += 5_000;
    await look(servers);

    expect(opened).toHaveLength(tries + 1);
  });

  it('keeps the others when a server goes, and joins the one that takes its port', async () => {
    const { servers, changed } = extension();
    const [first, second] = await connectBoth(servers);
    changed.mockClear();

    stop(first.server);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    clock += 60_000;
    await look(servers);
    expect(opened).toHaveLength(2);
    expect(servers.isConnected()).toBe(true);

    const back = await serverOn(ports[0]!);
    tell(second.server, [ports[0]]);
    await vi.waitFor(() => expect(connectionsTo(back.server)).toBe(1));
    expect(connectionsTo(second.server)).toBe(1);
  });

  it('reports the change when the only server goes away', async () => {
    const { server } = await serverOn(ports[0]!);
    const { servers, changed } = extension();
    await look(servers);
    changed.mockClear();

    stop(server);

    await vi.waitFor(() => expect(servers.isConnected()).toBe(false));
    expect(changed).toHaveBeenCalled();
  });
});

describe('a message from a server', () => {
  it('is answered on the socket it came from', async () => {
    const { servers } = extension(async (message) => ({ type: 'response', to: message }));
    const [first, second] = await connectBoth(servers);

    for (const socket of second.server.clients) socket.send(REQUEST);

    await vi.waitFor(() =>
      expect(second.received).toEqual([{ type: 'response', to: JSON.parse(REQUEST) }]),
    );
    expect(first.received).toEqual([]);
  });

  it('gets nothing back when there is no reply to it', async () => {
    const { server, received } = await serverOn(ports[0]!);
    const answer = vi.fn(async () => undefined);
    const { servers } = extension(answer);
    await look(servers);
    const chunk = { type: 'chunk', id: 'gone', data: 'YWJj' };

    for (const socket of server.clients) socket.send(JSON.stringify(chunk));

    await vi.waitFor(() => expect(answer).toHaveBeenCalledWith(chunk));
    expect(received).toEqual([]);
  });

  it.each([
    ['is not JSON', 'not json'],
    ['is JSON of another shape', 'null'],
    ['has a type the protocol does not know', '{"type":"shutdown","id":"a1"}'],
    ['lacks what its type needs', '{"type":"request","id":"a1","method":"GET"}'],
    ['is binary', Buffer.from([1, 2, 3])],
  ])('ends the connection when it %s', async (_name, frame) => {
    const { server, received } = await serverOn(ports[0]!);
    const answer = vi.fn(async () => ({ type: 'response' }));
    const { servers, changed } = extension(answer);
    await look(servers);
    changed.mockClear();

    for (const socket of server.clients) socket.send(frame);

    await vi.waitFor(() => expect(servers.isConnected()).toBe(false));
    expect(changed).toHaveBeenCalled();
    expect(answer).not.toHaveBeenCalled();
    expect(received).toEqual([]);

    await look(servers);
    expect(servers.isConnected()).toBe(true);
  });
});

describe('keepAlive', () => {
  it('sends a keepalive message to every connected server', async () => {
    const { servers } = extension();
    const [first, second] = await connectBoth(servers);

    servers.keepAlive();

    await vi.waitFor(() => {
      expect(first.received).toEqual([{ type: 'keepalive' }]);
      expect(second.received).toEqual([{ type: 'keepalive' }]);
    });
  });
});
