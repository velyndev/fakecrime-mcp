import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { connect, type AddressInfo } from 'node:net';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import { z } from 'zod';
import { NotConnectedError, UnavailableError } from './errors.js';
import type { Transport, WireRequest, WireResponse } from './transport.js';

/** Each running server takes one, so this is also how many assistant apps can run it at once. */
export const PORTS: readonly number[] = [24120, 24121, 24122, 24123, 24124];
export const EXTENSION_ID = 'aglmdobdikpbdfbbcjelljplagdknmmc';

// A sleeping extension wakes every 30 seconds to look for servers.
const CONNECT_WAIT_MS = 35_000;
// How often a server with an extension checks which other ports of the range have a server.
const PEERS_MS = 5_000;
// A chunk travels as base64 in one JSON message, far below the 64 MiB the browser allows a
// message between the parts of an extension.
const CHUNK_BYTES = 1024 * 1024;

type FormPart =
  { name: string; value: string } | { name: string; filename: string; type: string; size: number };

/**
 * Everything that crosses the socket. The server sends `request`, followed by the bytes of its
 * file parts as base64 `chunk`s, one file after the other. The extension confirms each chunk with
 * `ack`, answers the request with `response` or `error`, and sends `keepalive` to stay awake.
 * The server also sends `servers`, the other ports of the range where a server listens, so that
 * the extension connects to those without trying ports where nothing listens.
 */
export type Message =
  | {
      type: 'request';
      id: string;
      method: string;
      path: string;
      headers: Record<string, string>;
      body?: string;
      form?: FormPart[];
    }
  | { type: 'chunk'; id: string; data: string }
  | { type: 'ack'; id: string }
  | {
      type: 'response';
      id: string;
      status: number;
      headers: Record<string, string>;
      url: string;
      text: string;
    }
  | { type: 'error'; id: string; message: string }
  | { type: 'keepalive' }
  | { type: 'servers'; ports: number[] };

type FromExtension = Extract<Message, { type: 'ack' | 'response' | 'error' | 'keepalive' }>;

const fromExtension: z.ZodType<FromExtension> = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ack'), id: z.string() }),
  z.object({
    type: z.literal('response'),
    id: z.string(),
    status: z.number(),
    headers: z.record(z.string(), z.string()),
    url: z.string(),
    text: z.string(),
  }),
  z.object({ type: z.literal('error'), id: z.string(), message: z.string() }),
  z.object({ type: z.literal('keepalive') }),
]);

export interface Bridge {
  /** The port it listens on at the moment. It can move to a lower one that has become free. */
  readonly port: number;
  /** Has the extension make the request from the user's fakecrime.bio tab. */
  transport: Transport;
  /** Resolves once an extension is connected, and rejects when none shows up in time. */
  connected(): Promise<void>;
  close(): Promise<void>;
}

interface Exchange {
  socket: WebSocket;
  resolve: (response: WireResponse) => void;
  reject: (error: Error) => void;
  /** Lets an upload go on once the extension has the chunk that was sent last. */
  acked?: () => void;
}

/** Listens on the first free port of `ports` for the browser extension. */
export async function openBridge(
  ports = PORTS,
  connectWaitMs = CONNECT_WAIT_MS,
  peersMs = PEERS_MS,
): Promise<Bridge> {
  const first = await listen(ports);
  if (!first) {
    throw new Error(
      `None of the ports ${ports[0]} to ${ports.at(-1)} on 127.0.0.1 is free. Every running ` +
        'fakecrime-mcp server takes one. Close an assistant app that runs it, then try again.',
    );
  }
  const exchanges = new Map<string, Exchange>();
  let server = first.on('connection', accept);
  let withoutExtensionSince = Date.now();
  let moving: Promise<void> | undefined;
  // What each extension was last told, so that it hears again only when that changes.
  const told = new WeakMap<WebSocket, string>();
  const peers = setInterval(() => void tellPeers().catch(() => undefined), peersMs).unref();

  const port = () => (server.address() as AddressInfo).port;

  async function tellPeers(): Promise<void> {
    if (server.clients.size === 0) return;
    const others = ports.filter((other) => other !== port());
    const taken = await Promise.all(others.map(isListening));
    const list = JSON.stringify(others.filter((_, index) => taken[index]));
    for (const socket of server.clients) {
      if ((told.get(socket) ?? '[]') === list) continue;
      told.set(socket, list);
      send(socket, { type: 'servers', ports: JSON.parse(list) });
    }
  }

  function accept(socket: WebSocket): void {
    // A peer that does not keep to the protocol is not the extension. It is cut off, and what
    // waits on it fails the way it does when no extension is connected.
    const drop = () => {
      fail(socket, new NotConnectedError());
      socket.terminate();
    };
    socket.on('error', drop);
    socket.on('message', (data) => {
      const message = parse(data);
      if (message) receive(socket, message);
      else drop();
    });
    socket.on('close', () => {
      if (server.clients.size === 0) withoutExtensionSince = Date.now();
      fail(
        socket,
        new UnavailableError(
          'The browser extension disconnected before fakecrime.bio answered. A change may ' +
            'still have gone through, so check the page before sending it again.',
        ),
      );
    });
  }

  function fail(socket: WebSocket, error: Error): void {
    for (const exchange of exchanges.values()) {
      if (exchange.socket === socket) exchange.reject(error);
    }
  }

  function receive(socket: WebSocket, message: FromExtension): void {
    if (message.type === 'keepalive') return;
    const exchange = exchanges.get(message.id);
    if (exchange?.socket !== socket) return;
    if (message.type === 'ack') exchange.acked?.();
    if (message.type === 'error') exchange.reject(new UnavailableError(message.message));
    if (message.type === 'response') {
      const { status, headers, url, text } = message;
      exchange.resolve({ status, headers, url, text });
    }
  }

  // With several extensions connected, the one that has been connected longest is used. The wait
  // for a first one is counted from when the bridge was last without any, not from each request:
  // once the extension has had its time to find this server, further requests fail at once.
  async function extension(): Promise<WebSocket> {
    if (server.clients.size === 0) {
      moving ??= moveDown().finally(() => (moving = undefined));
      await moving;
    }
    const [connected] = server.clients;
    if (connected) return connected;
    const remaining = withoutExtensionSince + connectWaitMs - Date.now();
    if (remaining <= 0) throw new NotConnectedError();
    try {
      const [socket] = await once(server, 'connection', { signal: AbortSignal.timeout(remaining) });
      return socket as WebSocket;
    } catch {
      throw new NotConnectedError();
    }
  }

  // An extension that starts fresh looks at the lowest port without a connection and no further.
  // A server above a port that another server has left would never be found there, so it takes
  // the lowest free port below its own, and the extension gets its time to find it anew.
  async function moveDown(): Promise<void> {
    const lower = await listen(ports.slice(0, ports.indexOf(port())));
    if (!lower) return;
    server.close();
    server = lower.on('connection', accept);
    withoutExtensionSince = Date.now();
  }

  function ask(socket: WebSocket, request: WireRequest): Promise<WireResponse> {
    const id = randomUUID();
    let timer: NodeJS.Timeout;
    return new Promise<WireResponse>((resolve, reject) => {
      exchanges.set(id, { socket, resolve, reject });
      const timeout = new DOMException('The request timed out.', 'TimeoutError');
      timer = setTimeout(reject, request.timeoutMs, timeout);
      deliver(socket, id, request).catch(reject);
    }).finally(() => {
      clearTimeout(timer);
      exchanges.delete(id);
    });
  }

  async function deliver(socket: WebSocket, id: string, request: WireRequest): Promise<void> {
    const { method, path, headers, body } = request;
    const parts = typeof body === 'object' ? [...body] : [];
    const content = typeof body === 'object' ? { form: parts.map(describe) } : { body };
    send(socket, { type: 'request', id, method, path, headers, ...content });

    const files = parts.flatMap(([, value]) => (typeof value === 'string' ? [] : value));
    for await (const data of chunksOf(files)) {
      const exchange = exchanges.get(id);
      if (!exchange) return;
      send(socket, { type: 'chunk', id, data });
      await new Promise<void>((acked) => {
        exchange.acked = acked;
      });
    }
  }

  return {
    get port() {
      return port();
    },
    transport: async (request) => ask(await extension(), request),
    connected: async () => void (await extension()),
    close: () =>
      new Promise((resolve) => {
        clearInterval(peers);
        for (const socket of server.clients) socket.terminate();
        server.close(() => resolve());
      }),
  };
}

/** A server on the first port of `ports` that is free, or undefined when none is. */
async function listen(ports: readonly number[]): Promise<WebSocketServer | undefined> {
  for (const port of ports) {
    const server = new WebSocketServer({
      host: '127.0.0.1',
      port,
      // The browser sets Origin on a handshake and a web page cannot change it, so this check is
      // what keeps pages out.
      verifyClient: ({ origin }: { origin: string }) =>
        origin === `chrome-extension://${EXTENSION_ID}`,
    });
    try {
      await once(server, 'listening');
      return server;
    } catch {
      // Taken, usually by the server that another assistant app runs.
    }
  }
  return undefined;
}

/** Whether something accepts a connection on `port` of this computer. */
function isListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
}

function parse(data: RawData): FromExtension | undefined {
  try {
    return fromExtension.parse(JSON.parse(String(data)));
  } catch {
    return undefined;
  }
}

function send(socket: WebSocket, message: Message): void {
  socket.send(JSON.stringify(message));
}

function describe([name, value]: [string, string | File]): FormPart {
  if (typeof value === 'string') return { name, value };
  return { name, filename: value.name, type: value.type, size: value.size };
}

async function* chunksOf(files: Blob[]): AsyncGenerator<string> {
  for (const file of files) {
    for (let offset = 0; offset < file.size; offset += CHUNK_BYTES) {
      const bytes = await file.slice(offset, offset + CHUNK_BYTES).arrayBuffer();
      yield Buffer.from(bytes).toString('base64');
    }
  }
}
