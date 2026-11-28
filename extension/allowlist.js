export const ORIGIN = 'https://fakecrime.bio';

const ROUTES = [
  { method: 'GET', path: /^\/api\/session$/ },
  { method: 'GET', path: /^\/dashboard$/ },
  { method: 'GET', path: /^\/bio(\/.*)?$/ },
  { method: 'GET', path: /^\/imagehost\/(configuration|gallery)$/ },
  { path: /^\/api\/bio(\/.*)?$/ },
  { method: 'PATCH', path: /^\/api\/imagehost\/configuration$/ },
  { method: 'POST', path: /^\/api\/imagehost\/upload$/ },
  // One upload, named by its id. The same route without an id deletes every upload.
  { method: 'DELETE', path: /^\/api\/imagehost\/gallery\/[\w-]+$/ },
];

const DOT_DOT = /(\.|%2e){2}/i;

/**
 * Returns the normalised path of a request the extension makes, and throws for every other one.
 * The list covers the bio and the image host and nothing else, so no request can reach account
 * settings, whoever asks for it.
 */
export function allowedPath(method, path) {
  if (DOT_DOT.test(path)) {
    throw refusal(method, path, 'a path must not contain "..".');
  }
  const url = onSite(path);
  if (!url) {
    throw refusal(method, path, 'it takes a path on fakecrime.bio that starts with "/".');
  }
  const listed = ROUTES.some(
    (route) => (!route.method || route.method === method) && route.path.test(url.pathname),
  );
  if (!listed) {
    throw refusal(method, path, 'it reaches the bio and image host routes of fakecrime.bio only.');
  }
  return url.pathname + url.search;
}

// The parser also reads "/\host" and "//host" as another site, which the origin check catches.
function onSite(path) {
  if (!path.startsWith('/')) return undefined;
  try {
    const url = new URL(path, ORIGIN);
    return url.origin === ORIGIN ? url : undefined;
  } catch {
    return undefined;
  }
}

function refusal(method, path, reason) {
  return new Error(`The fakecrime-mcp extension refused ${method} ${path}: ${reason}`);
}
