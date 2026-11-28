import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  createServer as createNodeServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { FakecrimeClient } from './fakecrime/client.js';
import type { Transport } from './fakecrime/transport.js';
import { createServer } from './server.js';

const MCP_PATH = '/mcp';
const MAX_BODY_BYTES = 4 * 1024 * 1024;

export interface HttpOptions {
  accessToken: string;
  /** Reaches fakecrime.bio through the browser on this machine. Shared by every request. */
  transport: Transport;
}

// Hashing first gives timingSafeEqual the equal-length inputs it insists on.
function sameSecret(a: string, b: string): boolean {
  const digest = (value: string) => createHash('sha256').update(value).digest();
  return timingSafeEqual(digest(a), digest(b));
}

function presentedCredential(req: IncomingMessage, path: string): string | undefined {
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '')?.[1];
  if (bearer) return bearer;
  try {
    return decodeURIComponent(path.slice(MCP_PATH.length + 1)) || undefined;
  } catch {
    return undefined;
  }
}

function reject(
  res: ServerResponse,
  status: number,
  message: string,
  headers: Record<string, string> = {},
): void {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  options: HttpOptions,
): Promise<void> {
  // The path can carry the credential, so the URL is never logged or echoed back.
  const path = (req.url ?? '').split('?', 1)[0] ?? '';

  if (path === '/healthz' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"status":"ok"}');
    return;
  }
  if (path !== MCP_PATH && !path.startsWith(`${MCP_PATH}/`)) return reject(res, 404, 'Not found.');
  if (req.method !== 'POST') {
    return reject(res, 405, 'Method not allowed. This endpoint takes POST.', { Allow: 'POST' });
  }

  // Every caller needs the access token, so a stranger who finds the address cannot have this
  // machine edit the page or download files. Local connections get no exemption: behind a tunnel
  // every caller arrives from 127.0.0.1.
  const presented = presentedCredential(req, path);
  if (!presented || !sameSecret(presented, options.accessToken)) {
    const message = presented
      ? "The credential is not this server's access token."
      : 'Credentials are required. Send the access token as a Bearer token, or as the path segment after /mcp/.';
    return reject(res, 401, message, { 'WWW-Authenticate': 'Bearer' });
  }

  // Stateless: each request gets its own server and transport, so nothing outlives the request
  // that presented the token. Paths in tool arguments would name files on this machine, not the
  // caller's, hence no local file access.
  const server = createServer({
    client: new FakecrimeClient(options.transport),
    allowLocalFiles: false,
  });
  // Answers are plain JSON. No tool streams, and tunnels and proxies do not all pass event streams.
  const transport = new StreamableHTTPServerTransport({
    enableJsonResponse: true,
    maxRequestBodySize: MAX_BODY_BYTES,
  });
  res.on('close', () => void server.close());
  await server.connect(transport);
  await transport.handleRequest(req, res);
}

export function createHttpServer(options: HttpOptions): Server {
  return createNodeServer((req, res) => {
    handle(req, res, options).catch((error: unknown) => {
      console.error(`Request failed: ${error instanceof Error ? error.message : String(error)}`);
      if (res.headersSent) res.end();
      else reject(res, 500, 'Internal server error.');
    });
  });
}

export function serveHttp(host: string, port: number, transport: Transport): void {
  const configuredToken = process.env.FAKECRIME_MCP_TOKEN;
  const accessToken = configuredToken || randomBytes(24).toString('base64url');
  const server = createHttpServer({ accessToken, transport });

  server.once('error', (error) => {
    console.error(`Could not listen on ${host}:${port}: ${error.message}`);
    process.exit(1);
  });
  server.listen(port, host, () => {
    // Port 0 asks the system for a free port, so the bound one is read back.
    const bound = (server.address() as AddressInfo).port;
    const url = `http://${host.includes(':') ? `[${host}]` : host}:${bound}${MCP_PATH}`;
    console.error(`fakecrime-mcp is serving Streamable HTTP on ${url}`);
    if (configuredToken) return;
    console.error(
      `FAKECRIME_MCP_TOKEN is not set, so this run uses a random token. Connect with:\n  ${url}/${accessToken}`,
    );
  });
}
