const LOGIN_REDIRECT = /^[0-9a-f]+:E\{"digest":"NEXT_REDIRECT;[^;"]*;\/login/m;

/**
 * What the answer to a request tells about the browser's sign-in to fakecrime.bio: true, false,
 * or undefined when it tells nothing. A signed-out browser is sent to the login page, by a
 * redirect or by a redirect row inside the page data, and gets no account from /api/session.
 */
export function signedIn(path, { status, url, text }) {
  if (new URL(url).pathname.startsWith('/login') || LOGIN_REDIRECT.test(text)) return false;
  if (status < 200 || status >= 300) return undefined;
  if (path !== '/api/session') return true;
  try {
    return Boolean(JSON.parse(text).data);
  } catch {
    return undefined;
  }
}
