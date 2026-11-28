#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { copyExtension, defaultExtensionFolder } from './extension.js';
import { openBridge } from './fakecrime/bridge.js';
import { FakecrimeClient } from './fakecrime/client.js';
import { NotLoggedInError } from './fakecrime/errors.js';
import { paced } from './fakecrime/pacing.js';
import { serveHttp } from './http.js';
import { createServer } from './server.js';
import { RUN_COMMAND, VERSION } from './version.js';

const HELP = `fakecrime-mcp ${VERSION}
Unofficial MCP server for reading and editing a fakecrime.bio page.

It reaches fakecrime.bio through a browser extension, from the tab of a Chromium browser
(Chrome, Brave or Edge) where you are signed in. The browser has to be running.

Usage:
  fakecrime-mcp [serve] [--http] [--port <port>] [--host <address>]
  fakecrime-mcp extension [<folder>]
  fakecrime-mcp status

  Through npx, fakecrime-mcp stands for:
  ${RUN_COMMAND}

Commands:
  serve       Run the MCP server on stdio. This is the default.
  extension   Copy the browser extension to <folder> and print how to load it. Without
              <folder> it goes to ${defaultExtensionFolder()}.
              Run it again after an update to renew the copy.
  status      Show whether the extension is connected and which account the browser is
              signed in as. The extension can take up to half a minute to notice a server
              that has just started, and status waits that long for it.

Options:
  --http             Serve Streamable HTTP on POST /mcp instead of stdio.
  --port <port>      Port for --http. Default 3939.
  --host <address>   Address for --http. Default 127.0.0.1.
  -h, --help         Show this help.
  -v, --version      Show the version.

Environment:
  FAKECRIME_MCP_TOKEN   Access token for --http. When unset, a random one is made at startup.`;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      http: { type: 'boolean', default: false },
      port: { type: 'string', default: '3939' },
      host: { type: 'string', default: '127.0.0.1' },
      help: { type: 'boolean', short: 'h', default: false },
      version: { type: 'boolean', short: 'v', default: false },
    },
  });
  if (values.help) return console.log(HELP);
  if (values.version) return console.log(VERSION);

  const [command = 'serve', folder] = positionals;
  if (command === 'extension') return extension(folder);
  if (command === 'status') return status();
  if (command !== 'serve') {
    throw new Error(`Unknown command "${command}". Add --help to see the usage.`);
  }
  if (!values.http) return serveStdio();

  const port = parsePort(values.port);
  // One bridge and one pace for all requests: a client is created for each of them, and they all
  // reach the site from the same browser.
  const bridge = await openBridge();
  serveHttp(values.host, port, paced(bridge.transport));
}

async function serveStdio(): Promise<void> {
  const bridge = await openBridge();
  const client = new FakecrimeClient(paced(bridge.transport));
  await createServer({ client, allowLocalFiles: true }).connect(new StdioServerTransport());
  // The listening bridge would keep the process running after the app that started it has gone.
  process.stdin.once('close', () => void bridge.close());
}

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`"${value}" is not a port. Use a number from 0 to 65535.`);
  }
  return port;
}

function extension(folder = defaultExtensionFolder()): void {
  console.log(`The extension is in ${copyExtension(folder)}

To load it in Chrome, Brave or Edge:
  1. Open chrome://extensions in the address bar.
  2. Switch on Developer mode.
  3. Click "Load unpacked" and choose that folder.

If it is loaded already, click the reload button on its card to pick up the new copy.
Then sign in to fakecrime.bio in that browser.`);
}

async function status(): Promise<void> {
  const bridge = await openBridge();
  try {
    console.log(
      'Waiting for the browser extension. It can take up to half a minute to notice a server ' +
        'that has just started.',
    );
    await bridge.connected();
    console.log('Extension: connected');

    const session = await new FakecrimeClient(bridge.transport).session();
    if (!session) throw new NotLoggedInError();
    console.log(`Account: signed in as ${session.username} (fakecrime.bio/${session.slug})`);
  } finally {
    await bridge.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
