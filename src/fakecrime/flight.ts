/**
 * Reads data out of a React flight payload, the `<hex id>:<json>` rows a dashboard page returns
 * when it is requested with `RSC: 1`. This is not a flight decoder: it finds props by name and
 * objects by shape, and decodes the few string encodings that occur inside plain data.
 */

const TEXT_TAG = 'T'.charCodeAt(0);
const ROW_REFERENCE = /^\$[0-9a-f]+$/;

type TextLookup = (id: string) => string | undefined;

/**
 * Returns the first value of prop `key` that is an object or array and that `accept` approves.
 *
 * A prop that repeats is sent in full once and as a string reference such as
 * `"$77:props:children:0:props:defaults"` everywhere else, and several components can use the same
 * prop name. Skipping string values and letting `accept` choose handles both.
 */
export function findProp<T>(
  payload: string,
  key: string,
  accept: (value: unknown) => value is T,
): T | undefined;
export function findProp(
  payload: string,
  key: string,
  accept?: (value: unknown) => boolean,
): unknown;
export function findProp(
  payload: string,
  key: string,
  accept: (value: unknown) => boolean = () => true,
): unknown {
  const needle = `"${key}":`;
  let texts: Map<string, string> | undefined;
  const text: TextLookup = (id) => (texts ??= textRows(payload)).get(id);

  for (let at = payload.indexOf(needle); at !== -1; at = payload.indexOf(needle, at + 1)) {
    const json = balancedValue(payload, at + needle.length);
    if (json === undefined) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      // The needle matched inside a text row, which is raw text and not JSON.
      continue;
    }
    const value = decode(parsed, text);
    if (accept(value)) return value;
  }
  return undefined;
}

/**
 * Returns every object in the payload that `accept` approves, in the order of the payload. This
 * reaches what `findProp` cannot: plain values, such as a name that stands next to an id, and
 * objects of one shape that sit under props whose names are not known.
 */
export function findObjects(
  payload: string,
  accept: (value: Record<string, unknown>) => boolean,
): Record<string, unknown>[] {
  const texts = textRows(payload);
  const found: Record<string, unknown>[] = [];

  function visit(value: unknown): void {
    if (value === null || typeof value !== 'object') return;
    const object = value as Record<string, unknown>;
    if (!Array.isArray(value) && accept(object)) found.push(object);
    Object.values(object).forEach(visit);
  }

  for (const { json } of rows(payload)) {
    if (json === undefined) continue;
    try {
      // A row can carry a tag in front of its JSON, such as the I of a module reference.
      visit(decode(JSON.parse(json.replace(/^[A-Z]+/, '')), (id) => texts.get(id)));
    } catch {
      // Not every row is JSON.
    }
  }
  return found;
}

/**
 * The addresses a payload redirects to in place of content. A page that may not be shown carries
 * an error row such as `20:E{"digest":"NEXT_REDIRECT;replace;/login?redirect=%2Fbio;307;"}`.
 */
export function redirectTargets(payload: string): string[] {
  const rows = payload.matchAll(/^[0-9a-f]+:E\{"digest":"NEXT_REDIRECT;[^;"]*;([^;"]*);/gm);
  return [...rows].flatMap(([, target]) => target ?? []);
}

function balancedValue(text: string, start: number): string | undefined {
  if (text[start] !== '{' && text[start] !== '[') return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      depth++;
    } else if (char === '}' || char === ']') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return undefined;
}

function decode(value: unknown, text: TextLookup): unknown {
  if (typeof value === 'string') return decodeString(value, text);
  if (Array.isArray(value)) return value.map((item) => decode(item, text));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, decode(item, text)]),
    );
  }
  return value;
}

/**
 * Flight reserves a leading `$`: `$$` escapes a literal `$`, `$<id>` points at another row and
 * `$D` stands in front of a date in ISO 8601.
 */
function decodeString(value: string, text: TextLookup): unknown {
  if (value === '$undefined') return undefined;
  if (value.startsWith('$$')) return value.slice(1);
  if (value.startsWith('$D')) return value.slice(2);
  if (ROW_REFERENCE.test(value)) return text(value.slice(1)) ?? value;
  return value;
}

function textRows(payload: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const { id, text } of rows(payload)) {
    if (text !== undefined) texts.set(id, text);
  }
  return texts;
}

/**
 * Walks the rows of a payload. A row ends at its line break, except a text row.
 *
 * React moves strings of 1024 characters or more out of the JSON into a row of their own,
 * `<id>:T<length in hex>,<text>`, and leaves `"$<id>"` behind. A long bio description arrives this
 * way. The length counts UTF-8 bytes and the text is neither escaped nor newline-terminated, so
 * rows have to be walked from the start of the payload, in bytes.
 */
function* rows(payload: string): Generator<{ id: string; text?: string; json?: string }> {
  const bytes = Buffer.from(payload);
  let start = 0;
  while (start < bytes.length) {
    const colon = bytes.indexOf(':', start);
    if (colon === -1) return;
    const id = bytes.toString('latin1', start, colon);
    if (bytes[colon + 1] === TEXT_TAG) {
      const comma = bytes.indexOf(',', colon);
      const end = comma + 1 + parseInt(bytes.toString('latin1', colon + 2, comma), 16);
      yield { id, text: bytes.toString('utf8', comma + 1, end) };
      start = end;
    } else {
      const newline = bytes.indexOf('\n', colon);
      if (newline === -1) return;
      yield { id, json: bytes.toString('utf8', colon + 1, newline) };
      start = newline + 1;
    }
  }
}
