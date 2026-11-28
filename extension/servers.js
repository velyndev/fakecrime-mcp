import { fromServer } from './protocol.js';

export const PORTS = [24120, 24121, 24122, 24123, 24124];

const KEEPALIVE = JSON.stringify({ type: 'keepalive' });

/**
 * Keeps a socket to every fakecrime-mcp server that listens on one of `ports` on this computer.
 * `open` makes a socket, `answer` resolves a message from a server to the reply it gets, if any,
 * and `changed` is called when a socket opens or closes.
 */
export function createServers({ ports, open, answer, changed }) {
  const sockets = new Map();

  function connect(port) {
    const socket = open(`ws://127.0.0.1:${port}`);
    sockets.set(port, socket);
    socket.onopen = changed;
    socket.onclose = () => {
      sockets.delete(port);
      changed();
    };
    socket.onmessage = async ({ data }) => {
      const message = fromServer(data);
      if (!message) return socket.close();
      const reply = await answer(message);
      if (reply) socket.send(JSON.stringify(reply));
    };
  }

  const isOpen = (socket) => socket.readyState === socket.OPEN;

  return {
    // A server takes the first free port, so a new one appears on the lowest port that has no
    // connection. Only that port is tried: the browser lists every attempt that finds no server
    // as an error on the extension's card.
    look() {
      for (const port of ports) {
        const socket = sockets.get(port);
        if (socket && isOpen(socket)) continue;
        if (!socket) connect(port);
        return;
      }
    },
    keepAlive() {
      for (const socket of sockets.values()) {
        if (isOpen(socket)) socket.send(KEEPALIVE);
      }
    },
    isConnected: () => [...sockets.values()].some(isOpen),
  };
}
