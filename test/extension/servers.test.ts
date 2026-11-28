import { once } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { createServers } from '../../extension/servers.js';
import { freePorts } from '../fixtures.js';

const REQUEST = '{"type":"request","id":"a1","method":"GET","path":"/api/session","headers":{}}';

let ports: number[];
let listening: WebSocketServer[];
let opened: WebSocket[];

beforeEach(async () => {
  ports = await freePorts(5);
  listening = [];
  opened = [];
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
  });
  return { servers, changed };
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
  it('tries the lowest port and no other while nothing is connected', async () => {
    await serverOn(ports[2]!);
    const { servers } = extension();

    for (let attempt = 0; attempt < 3; attempt++) await look(servers);

    expect(opened.map((socket) => socket.url)).toEqual(Array(3).fill(address(ports[0])));
    expect(servers.isConnected()).toBe(false);
  });

  it('starts no second attempt while one is under way', () => {
    const { servers } = extension();

    servers.look();
    servers.look();
    servers.look();

    expect(opened).toHaveLength(1);
  });

  it('moves on to the next port once the ones below it are connected', async () => {
    const [first, second] = [await serverOn(ports[0]!), await serverOn(ports[1]!)];
    const { servers, changed } = extension();
    expect(servers.isConnected()).toBe(false);

    await look(servers);
    expect(servers.isConnected()).toBe(true);
    expect(changed).toHaveBeenCalled();
    expect([connectionsTo(first.server), connectionsTo(second.server)]).toEqual([1, 0]);

    await look(servers);
    await vi.waitFor(() => expect(connectionsTo(second.server)).toBe(1));

    await look(servers);
    await look(servers);
    expect(opened.map((socket) => socket.url)).toEqual(
      [ports[0], ports[1], ports[2], ports[2]].map(address),
    );
    expect(connectionsTo(first.server)).toBe(1);
  });

  it('finds a server that has started since the last look', async () => {
    const { servers } = extension();
    await look(servers);
    expect(servers.isConnected()).toBe(false);

    const { server } = await serverOn(ports[0]!);
    await look(servers);

    await vi.waitFor(() => expect(connectionsTo(server)).toBe(1));
    expect(servers.isConnected()).toBe(true);
  });

  it('goes back to a lower port when its server has gone, and keeps the others', async () => {
    const [first, second] = [await serverOn(ports[0]!), await serverOn(ports[1]!)];
    const { servers, changed } = extension();
    await look(servers);
    await look(servers);
    await vi.waitFor(() => expect(connectionsTo(second.server)).toBe(1));
    changed.mockClear();

    stop(first.server);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    await look(servers);
    expect(opened.at(-1)?.url).toBe(address(ports[0]));
    expect(servers.isConnected()).toBe(true);

    const back = await serverOn(ports[0]!);
    await look(servers);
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
    const [first, second] = [await serverOn(ports[0]!), await serverOn(ports[1]!)];
    const { servers } = extension(async (message) => ({ type: 'response', to: message }));
    await look(servers);
    await look(servers);
    await vi.waitFor(() => expect(connectionsTo(second.server)).toBe(1));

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
    const [first, second] = [await serverOn(ports[0]!), await serverOn(ports[1]!)];
    const { servers } = extension();
    await look(servers);
    await look(servers);
    await vi.waitFor(() => expect(connectionsTo(second.server)).toBe(1));

    servers.keepAlive();

    await vi.waitFor(() => {
      expect(first.received).toEqual([{ type: 'keepalive' }]);
      expect(second.received).toEqual([{ type: 'keepalive' }]);
    });
  });
});
