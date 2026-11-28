import { allowedPath } from './allowlist.js';

/**
 * Answers what a server sends. A request is checked against the allowlist and handed to the
 * content script of a fakecrime.bio tab, and the chunks of its upload follow it to the same tab.
 * `tabs.ready()` resolves to a tab whose content script is listening, and `tabs.send` delivers one
 * message to it and resolves with what the script answers.
 */
export function createRelay(tabs) {
  const uploads = new Map();

  async function request(message) {
    const path = allowedPath(message.method, message.path);
    const tab = tabs.ready();
    if (message.form) uploads.set(message.id, tab);
    try {
      return await tabs.send(await tab, { ...message, path });
    } finally {
      uploads.delete(message.id);
    }
  }

  async function chunk(message) {
    const tab = uploads.get(message.id);
    if (!tab) return undefined;
    await tabs.send(await tab, message);
    return { type: 'ack', id: message.id };
  }

  // A chunk that cannot be delivered gets no reply: the request it belongs to reports the failure.
  return (message) =>
    message.type === 'chunk'
      ? chunk(message).catch(() => undefined)
      : request(message).catch((error) => ({
          type: 'error',
          id: message.id,
          message: error.message,
        }));
}
