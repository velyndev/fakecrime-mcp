import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { FakecrimeClient } from '../src/fakecrime/client.js';
import type { Transport } from '../src/fakecrime/transport.js';
import type { Bio } from '../src/fakecrime/types.js';
import { createServer } from '../src/server.js';
import { envelope, flightResponse, wire } from './fixtures.js';

export interface SentRequest {
  method: string;
  path: string;
  /** A JSON body as parsed, a multipart body as returned by `formParts`. */
  body?: unknown;
}

export const done = (data: unknown = null) => envelope(200, 'ok', 'Done.', data);

/** The site's answer to a value it does not take. It names a kind of problem and no field. */
export const invalid = (code = 'required', message = 'This field is required.') =>
  envelope(422, code, message);

export const FIELD_NOT_NAMED = 'The site does not say which field this is about.';

/** Serves the bio for reads and answers every write with `write`. */
export const withBio =
  (bio: Bio, write: () => Response = done) =>
  ({ method }: SentRequest) =>
    method === 'GET' ? flightResponse({ defaults: bio }) : write();

/** Serves `before` until something is written and `after` from then on. */
export function changingBio(before: Bio, after: Bio, write: () => Response = done) {
  let bio = before;
  return ({ method }: SentRequest) => {
    if (method === 'GET') return flightResponse({ defaults: bio });
    bio = after;
    return write();
  };
}

/** A multipart body as an object: text parts as strings, file parts by name, type and content. */
async function formParts(form: FormData): Promise<Record<string, unknown>> {
  const parts: Record<string, unknown> = {};
  for (const [name, value] of form) {
    parts[name] =
      typeof value === 'string'
        ? value
        : { name: value.name, type: value.type, text: await value.text() };
  }
  return parts;
}

/**
 * Connects an MCP client to a server whose requests to the site are recorded in `requests` and
 * answered by `respond`. Nothing reaches a browser, and nothing is paced.
 */
export async function connect(
  respond: (request: SentRequest) => Response = () => done(),
  allowLocalFiles = true,
) {
  const requests: SentRequest[] = [];
  const answer: Transport = async ({ method, path, body }) => {
    const request: SentRequest = { method, path: new URL(path, 'https://fakecrime.bio').pathname };
    if (typeof body === 'string') request.body = JSON.parse(body);
    if (body instanceof FormData) request.body = await formParts(body);
    requests.push(request);
    return wire(respond(request));
  };
  const server = createServer({ client: new FakecrimeClient(answer), allowLocalFiles });
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return { client, requests };
}

export async function call(client: Client, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const [first] = result.content as { type: string; text: string }[];
  return { isError: result.isError === true, text: first?.text ?? '' };
}
