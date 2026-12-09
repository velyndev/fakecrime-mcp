import { fromServer } from './protocol.js';

export const PORTS = [24120, 24121, 24122, 24123, 24124];

const KEEPALIVE = JSON.stringify({ type: 'keepalive' });
// After a look that finds no server, the next one waits this long, twice as long after each
// further miss, up to the most. A new server waits 35 seconds for the extension to find it.
const FIRST_WAIT_MS = 5_000;
const MOST_WAIT_MS = 25_000;

/**
 * Keeps a socket to every fakecrime-mcp server that listens on one of `ports` on this computer.
 * `open` makes a socket, `answer` resolves a message from a server to the reply it gets, if any,
 * and `changed` is called when a socket opens or closes.
 */
export function createServers({
  ports,
  open,
  answer,
  changed,
  firstWaitMs = FIRST_WAIT_MS,
  now = Date.now,
}) {
  const sockets = new Map();
  let wait = firstWaitMs;
  let nextLook = 0;

  function connect(port) {
    const socket = open(`ws://127.0.0.1:${port}`);
    let opened = false;
    sockets.set(port, socket);
    socket.onopen = () => {
      opened = true;
      wait = firstWaitMs;
      changed();
    };
    socket.onclose = () => {
      sockets.delete(port);
      if (!opened) {
        nextLook = now() + wait;
        wait = Math.min(wait * 2, MOST_WAIT_MS);
      }
      changed();
    };
    socket.onmessage = async ({ data }) => {
      const message = fromServer(data);
      if (!message) return socket.close();
      if (message.type === 'servers') return join(message.ports);
      const reply = await answer(message);
      if (reply) socket.send(JSON.stringify(reply));
    };
  }

  function join(listed) {
    for (const port of listed) {
      if (ports.includes(port) && !sockets.has(port)) connect(port);
    }
  }

  const isOpen = (socket) => socket.readyState === socket.OPEN;
  const isConnected = () => [...sockets.values()].some(isOpen);

  return {
    // The browser logs every attempt that finds no server as an error, so only the lowest port is
    // tried, and only while nothing is connected: a connected server names the others.
    look() {
      if (sockets.size === 0 && now() >= nextLook) connect(ports[0]);
    },
    keepAlive() {
      for (const socket of sockets.values()) {
        if (isOpen(socket)) socket.send(KEEPALIVE);
      }
    },
    isConnected,
  };
}
