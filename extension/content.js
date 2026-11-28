// Everything is scoped to this function because the file can run twice in one page, from the
// manifest and again after the extension is reloaded, and top-level names would then collide.
(() => {
  const MAX_FILE_BYTES = 100 * 1024 * 1024;
  const RELAYED_HEADERS = ['content-type', 'retry-after', 'cf-mitigated'];
  const UNREACHABLE =
    'The browser could not reach fakecrime.bio. Check the network, and check the page before ' +
    'repeating a change.';

  // By request id, the function that takes the next chunk of an upload whose bytes are arriving.
  const uploads = new Map();

  chrome.runtime.onMessage.addListener((message, _sender, respond) => {
    if (message.type === 'request') {
      answer(message).then(respond);
      // Returning true keeps the channel open until the answer is ready.
      return true;
    }
    if (message.type === 'chunk') uploads.get(message.id)?.(message.data);
    respond(true);
  });

  async function answer({ id, method, path, headers, body, form }) {
    if (form?.some((part) => part.size > MAX_FILE_BYTES)) {
      return failure(id, 'A file is larger than 100 MB, the limit for an upload.');
    }
    try {
      // A relative address would follow a <base> element in the page. The origin cannot be moved.
      const response = await fetch(new URL(path, location.origin), {
        method,
        headers,
        body: form ? await assembled(id, form) : body,
        credentials: 'same-origin',
      });
      return {
        type: 'response',
        id,
        status: response.status,
        headers: relayed(response.headers),
        url: response.url,
        text: await response.text(),
      };
    } catch {
      return failure(id, UNREACHABLE);
    }
  }

  function failure(id, message) {
    return { type: 'error', id, message };
  }

  function relayed(headers) {
    const present = RELAYED_HEADERS.filter((name) => headers.has(name));
    return Object.fromEntries(present.map((name) => [name, headers.get(name)]));
  }

  /**
   * The form a request describes. File parts name their size, and their bytes arrive afterwards
   * as base64 chunks, one file after the other. The form is ready when all of them are here.
   */
  function assembled(id, parts) {
    const expected = parts.reduce((sum, part) => sum + (part.size ?? 0), 0);
    if (expected === 0) return formOf(parts, new Blob());

    const chunks = [];
    let received = 0;
    return new Promise((resolve) => {
      uploads.set(id, (data) => {
        const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
        chunks.push(bytes);
        received += bytes.length;
        if (received < expected) return;
        uploads.delete(id);
        resolve(formOf(parts, new Blob(chunks)));
      });
    });
  }

  function formOf(parts, bytes) {
    const form = new FormData();
    let offset = 0;
    for (const part of parts) {
      if ('value' in part) {
        form.append(part.name, part.value);
      } else {
        form.append(part.name, bytes.slice(offset, offset + part.size, part.type), part.filename);
        offset += part.size;
      }
    }
    return form;
  }
})();
