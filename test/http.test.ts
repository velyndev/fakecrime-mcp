import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NotConnectedError } from '../src/fakecrime/errors.js';
import type { Transport } from '../src/fakecrime/transport.js';
import { createHttpServer } from '../src/http.js';
import { flightResponse, sampleBio, wire } from './fixtures.js';

const TOKEN = 'access-token-for-tests';

describe('HTTP server', () => {
  let server: Server;
  let base: string;
  let pathsAskedOfSite: string[];

  // Stands in for the browser. Everything else is the test talking to the server.
  const browser: Transport = async ({ path }) => {
    pathsAskedOfSite.push(path);
    return wire(flightResponse({ defaults: sampleBio }));
  };

  async function listen(transport: Transport = browser): Promise<void> {
    server = createHttpServer({ accessToken: TOKEN, transport });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  function post(path: string, headers: Record<string, string> = {}, body?: string) {
    const initialize = {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'test', version: '0.0.0' },
      },
    };
    return fetch(base + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: body ?? JSON.stringify(initialize),
    });
  }

  async function readAccountOver(path: string, headers?: Record<string, string>) {
    const client = new Client({ name: 'test', version: '0.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(base + path), {
      requestInit: { headers },
    });
    await client.connect(transport);
    const result = await client.callTool({ name: 'get_bio', arguments: { sections: ['account'] } });
    await client.close();
    return result;
  }

  beforeEach(async () => {
    pathsAskedOfSite = [];
    await listen();
  });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('serves the access token, as a Bearer value or in the path', async () => {
    const viaHeader = await readAccountOver('/mcp', { Authorization: `Bearer ${TOKEN}` });
    const viaPath = await readAccountOver(`/mcp/${TOKEN}`);

    expect(viaHeader.isError).toBeFalsy();
    expect(viaPath.isError).toBeFalsy();
    expect(pathsAskedOfSite).toEqual(['/bio/customization?_rsc', '/bio/customization?_rsc']);
  });

  it('answers 401 without a credential or with any value that is not the token', async () => {
    const missing = await post('/mcp');
    const wrong = await post('/mcp/not-the-token');
    const wrongBearer = await post('/mcp', { Authorization: `Bearer ${TOKEN.slice(0, -1)}` });
    const malformed = await post('/mcp/%E0%A4%A');

    expect(missing.status).toBe(401);
    expect(missing.headers.get('www-authenticate')).toBe('Bearer');
    expect(await missing.text()).toContain('Credentials are required');
    expect(wrong.status).toBe(401);
    expect(await wrong.text()).not.toContain('not-the-token');
    expect(wrongBearer.status).toBe(401);
    expect(malformed.status).toBe(401);
    expect(pathsAskedOfSite).toEqual([]);
  });

  it('reports a missing extension as the result of the tool, not as a refusal', async () => {
    await new Promise((resolve) => server.close(resolve));
    await listen(() => Promise.reject(new NotConnectedError()));

    const result = await readAccountOver(`/mcp/${TOKEN}`);
    const [content] = result.content as { text: string }[];

    expect(result.isError).toBe(true);
    expect(content?.text).toContain('browser extension is not connected');
  });

  it('answers an authenticated initialize as plain JSON, with the server instructions', async () => {
    const response = await post('/mcp', { Authorization: `Bearer ${TOKEN}` });
    const body = (await response.json()) as { result: { instructions: string } };

    expect(response.status).toBe(200);
    expect(body.result.instructions).toContain('get_bio');
  });

  it('decides by the credential alone, whatever Origin the request carries', async () => {
    const withToken = await post(`/mcp/${TOKEN}`, { Origin: 'https://assistant.example' });
    const withoutCredential = await post('/mcp', { Origin: 'http://localhost:3939' });

    expect(withToken.status).toBe(200);
    expect(withoutCredential.status).toBe(401);
  });

  it('refuses a body over 4 MB', async () => {
    const response = await post(`/mcp/${TOKEN}`, {}, JSON.stringify('x'.repeat(5 * 1024 * 1024)));
    expect(response.status).toBe(413);
  });

  it('answers the health check and rejects other paths and methods', async () => {
    const health = await fetch(`${base}/healthz`);
    const unknown = await fetch(`${base}/metrics`);
    const wrongMethod = await fetch(`${base}/mcp/${TOKEN}`);

    expect(health.status).toBe(200);
    expect(unknown.status).toBe(404);
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get('allow')).toBe('POST');
  });
});
