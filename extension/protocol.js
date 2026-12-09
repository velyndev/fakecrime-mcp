const isString = (value) => typeof value === 'string';

function isPart(part) {
  if (!isString(part.name)) return false;
  if (isString(part.value)) return true;
  const sized = Number.isSafeInteger(part.size) && part.size >= 0;
  return isString(part.filename) && isString(part.type) && sized;
}

function isRequest({ id, method, path, headers, body, form }) {
  return (
    [id, method, path].every(isString) &&
    !Array.isArray(headers) &&
    Object.values(headers).every(isString) &&
    (body === undefined || isString(body)) &&
    (form === undefined || form.every(isPart))
  );
}

/**
 * The message in a frame from a server, or undefined when the frame holds nothing the protocol
 * knows. A frame so malformed that a check throws on it counts as that too.
 */
export function fromServer(data) {
  try {
    const message = JSON.parse(data);
    if (message.type === 'request' && isRequest(message)) return message;
    if (message.type === 'chunk' && isString(message.id) && isString(message.data)) return message;
    if (message.type === 'servers' && message.ports.every(Number.isSafeInteger)) return message;
  } catch {}
  return undefined;
}
