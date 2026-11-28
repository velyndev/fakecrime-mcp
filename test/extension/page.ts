import { vi } from 'vitest';

type Listener = (message: unknown, sender: unknown, respond: (answer: unknown) => void) => unknown;

export interface Page {
  /** Delivers a message the way the service worker does and resolves with the script's answer. */
  send: (message: unknown) => Promise<unknown>;
}

/**
 * Runs the content script in a stand-in for a fakecrime.bio page: `chrome`, `location` and
 * `fetch` are the only things it takes from the browser. Unstub the globals after each test.
 */
export async function openPage(fetch: (url: URL, init: RequestInit) => Promise<Response>) {
  const listeners: Listener[] = [];
  vi.stubGlobal('chrome', {
    runtime: { onMessage: { addListener: (listener: Listener) => listeners.push(listener) } },
  });
  vi.stubGlobal('location', { origin: 'https://fakecrime.bio' });
  vi.stubGlobal('fetch', fetch);

  vi.resetModules();
  const script: string = '../../extension/content.js';
  await import(script);

  const [listener] = listeners;
  if (!listener) throw new Error('The content script registered no listener.');
  const page: Page = {
    send: (message) => new Promise((resolve) => listener(message, {}, resolve)),
  };
  return page;
}

/** A response as `fetch` resolves it, with the address it came from. */
export function fetched(body: string, init: ResponseInit & { url: string }): Response {
  const response = new Response(body, init);
  Object.defineProperty(response, 'url', { value: init.url });
  return response;
}
