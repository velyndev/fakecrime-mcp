import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket, WebSocketServer } from 'ws';
import { EXTENSION_ID, openBridge, type Bridge } from '../../src/fakecrime/bridge.js';
import { FakecrimeClient } from '../../src/fakecrime/client.js';
import { envelope, freePorts } from '../fixtures.js';
import { fetched, openPage, type Page } from './page.js';

// The worker looks on fixed ports. Here it gets free ones, so that a test never talks to a server
// that is really running on this computer, and it looks again without waiting after a miss.
const ports = vi.hoisted((): number[] => []);
vi.mock('../../extension/servers.js', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../extension/servers.js')>();
  return {
    ...original,
    PORTS: ports,
    createServers: (options: object) =>
      original.createServers({ ...options, firstWaitMs: 0 } as Parameters<
        typeof original.createServers
      >[0]),
  };
});

interface Tab {
  id: number;
  status: 'loading' | 'complete' | 'unloaded';
  discarded: boolean;
  /** Whether a content script answers in the tab. */
  listening: boolean;
}

const opened: WebSocket[] = [];

class ExtensionSocket extends WebSocket {
  constructor(url: string) {
    super(url, { origin: `chrome-extension://${EXTENSION_ID}` });
    // Unlike the browser's socket, this one throws when a failed connection has no listener.
    this.on('error', () => undefined);
    opened.push(this);
  }
}

/** Waits in real time. `vi.waitFor` would move the faked interval timers along with it. */
async function until(condition: () => boolean): Promise<void> {
  while (!condition()) await sleep(10);
}

const account = { username: 'Moth', slug: 'moth', avatar: null };

let bridge: Bridge | undefined;
let signedIn: boolean;
let tabs: Tab[];
let page: Page;
let wake: { alarm: () => void; startup: () => void };

const action = {
  badge: '',
  title: '',
  setBadgeText: vi.fn(({ text }: { text: string }) => void (action.badge = text)),
  setBadgeBackgroundColor: vi.fn(),
  setTitle: vi.fn(({ title }: { title: string }) => void (action.title = title)),
};
const createAlarm = vi.fn();
const createTab = vi.fn(async () => load({ id: 40 + tabs.length, listening: true }));
const reloadTab = vi.fn(async (id: number) => void load(tabs.find((tab) => tab.id === id)!));
const executeScript = vi.fn(async ({ target }: { target: { tabId: number }; files: string[] }) => {
  tabs.find((tab) => tab.id === target.tabId)!.listening = true;
});

/** Puts a tab into the browser the way a navigation does: loading first, complete a moment later. */
function load(tab: Partial<Tab> & { id: number }): Tab {
  const loading = Object.assign(tab, { status: 'loading', discarded: false, listening: true });
  if (!tabs.includes(loading as Tab)) tabs.push(loading as Tab);
  setTimeout(() => (loading.status = 'complete'), 30);
  return loading as Tab;
}

const openTab = (fields: Partial<Tab> = {}): Tab => {
  const tab: Tab = { id: 7, status: 'complete', discarded: false, listening: true, ...fields };
  tabs.push(tab);
  return tab;
};

/** Runs the service worker against a stand-in for the browser's extension API. */
async function startWorker(): Promise<void> {
  page = await openPage(async () =>
    fetched(await envelope(200, 'ok', 'Done.', signedIn ? account : null).text(), {
      url: 'https://fakecrime.bio/api/session',
      headers: { 'content-type': 'application/json' },
    }),
  );
  vi.stubGlobal('WebSocket', ExtensionSocket);
  vi.stubGlobal('chrome', {
    action,
    alarms: {
      create: createAlarm,
      onAlarm: { addListener: (listener: () => void) => (wake.alarm = listener) },
    },
    runtime: { onStartup: { addListener: (listener: () => void) => (wake.startup = listener) } },
    scripting: { executeScript },
    tabs: {
      query: async () => [...tabs],
      get: async (id: number) => ({ ...tabs.find((tab) => tab.id === id)! }),
      create: createTab,
      reload: reloadTab,
      sendMessage: async (id: number, message: unknown) => {
        if (!tabs.find((tab) => tab.id === id)?.listening) {
          throw new Error('Could not establish connection. Receiving end does not exist.');
        }
        return page.send(message);
      },
    },
  });
  await import('../../extension/worker.js');
}

/** A client on a server that the worker, already running, finds on one of its next looks. */
async function client(): Promise<FakecrimeClient> {
  bridge ??= await openBridge(ports);
  let found = false;
  void bridge.connected().then(() => (found = true));
  while (!found) {
    wake.alarm();
    await sleep(10);
  }
  return new FakecrimeClient(bridge.transport);
}

const session = async () => (await client()).session();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setInterval'] });
  vi.clearAllMocks();
  ports.splice(0, ports.length, ...(await freePorts(5)));
  signedIn = true;
  tabs = [];
  wake = { alarm: () => undefined, startup: () => undefined };
});

afterEach(async () => {
  await bridge?.close();
  bridge = undefined;
  // The worker reacts to a closing socket, so every socket has to be closed while it has a browser.
  for (const socket of opened) socket.terminate();
  await until(() => opened.every((socket) => socket.readyState === WebSocket.CLOSED));
  opened.length = 0;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('looking for servers', () => {
  it('starts with an alarm every half minute and the badge off', async () => {
    await startWorker();

    expect(createAlarm).toHaveBeenCalledExactlyOnceWith('look', { periodInMinutes: 0.5 });
    expect(action.badge).toBe('off');
    expect(action.title).toContain('not connected');
  });

  it('connects to a server that is running when it starts, and shows on', async () => {
    bridge = await openBridge(ports);
    await startWorker();

    await bridge.connected();
    await until(() => action.badge === 'on');
    expect(action.title).toBe('fakecrime-mcp: connected');
  });

  it.each([
    ['when the alarm fires', () => wake.alarm()],
    ['when the browser starts', () => wake.startup()],
    ['every 5 seconds while it is awake', () => vi.advanceTimersByTime(5_000)],
  ])('finds a server that started later %s', async (_name, trigger) => {
    await startWorker();
    await sleep(50);
    bridge = await openBridge(ports, 500);

    trigger();

    await expect(bridge.connected()).resolves.toBeUndefined();
  });

  it('shows off again when the server goes away', async () => {
    bridge = await openBridge(ports);
    await startWorker();
    await until(() => action.badge === 'on');

    await bridge.close();

    await until(() => action.badge === 'off');
  });

  it('sets the badge once per change, however often it looks', async () => {
    await startWorker();
    for (let look = 0; look < 3; look++) {
      wake.alarm();
      await sleep(30);
    }

    expect(action.setBadgeText).toHaveBeenCalledTimes(1);
  });

  it('sends a keepalive message every 20 seconds while a server is connected', async () => {
    const server = new WebSocketServer({ host: '127.0.0.1', port: ports[0] });
    const received: string[] = [];
    server.on('connection', (socket) =>
      socket.on('message', (data) => received.push(String(data))),
    );
    await once(server, 'listening');
    await startWorker();
    await until(() => server.clients.size === 1);

    vi.advanceTimersByTime(19_999);
    await sleep(30);
    expect(received).toEqual([]);
    vi.advanceTimersByTime(1);

    await until(() => received.length > 0);
    expect(received).toEqual(['{"type":"keepalive"}']);
    for (const socket of server.clients) socket.terminate();
    server.close();
  });
});

describe('a request', () => {
  it('is made in the fakecrime.bio tab that is open', async () => {
    openTab();
    await startWorker();

    await expect(session()).resolves.toEqual(account);
    expect(createTab).not.toHaveBeenCalled();
    expect(executeScript).not.toHaveBeenCalled();
  });

  it('gets the content script injected into a tab that has none', async () => {
    openTab({ listening: false });
    await startWorker();

    await expect(session()).resolves.toEqual(account);
    expect(executeScript).toHaveBeenCalledExactlyOnceWith({
      target: { tabId: 7 },
      files: ['content.js'],
    });
  });

  it('opens a tab in the background when none is open, and waits until it has loaded', async () => {
    await startWorker();

    await expect(session()).resolves.toEqual(account);
    expect(createTab).toHaveBeenCalledExactlyOnceWith({
      url: 'https://fakecrime.bio',
      active: false,
    });
    expect(tabs.map((tab) => tab.status)).toEqual(['complete']);
  });

  it('opens one tab for two requests that arrive together', async () => {
    await startWorker();
    const server = await client();

    await Promise.all([server.session(), server.session()]);

    expect(createTab).toHaveBeenCalledTimes(1);
  });

  it('prefers a loaded tab, and reloads a discarded one when it is the only one', async () => {
    openTab({ id: 3, status: 'unloaded', discarded: true, listening: false });
    openTab({ id: 4 });
    await startWorker();

    await session();
    expect(reloadTab).not.toHaveBeenCalled();

    tabs.pop();
    await session();
    expect(reloadTab).toHaveBeenCalledExactlyOnceWith(3);
    expect(createTab).not.toHaveBeenCalled();
  });

  it('fails with what to do when no tab can be used', async () => {
    openTab({ listening: false });
    executeScript.mockRejectedValueOnce(new Error('Frame with ID 0 is showing error page'));
    await startWorker();

    await expect(session()).rejects.toThrow(
      'The fakecrime-mcp extension could not use a fakecrime.bio tab (Frame with ID 0 is ' +
        'showing error page). Open https://fakecrime.bio in the browser that has the extension, ' +
        'then try again.',
    );
  });
});

describe('the badge', () => {
  it('shows ! once an answer says the browser is signed out, and on when it is signed in again', async () => {
    openTab();
    signedIn = false;
    await startWorker();

    await expect(session()).resolves.toBeNull();
    expect(action.badge).toBe('!');
    expect(action.title).toBe('fakecrime-mcp: sign in to fakecrime.bio in this browser');

    signedIn = true;
    await session();
    expect(action.badge).toBe('on');
  });
});
