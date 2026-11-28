import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTools } from './tools/index.js';
import type { ToolContext } from './tools/shared.js';
import { VERSION } from './version.js';

const INSTRUCTIONS = [
  "These tools read and edit the signed-in user's page on fakecrime.bio, a public profile page, together with its custom badges and view statistics, and the settings and uploads of their fakecrime.bio image host.",
  'Read the page with get_bio before changing it. Its sections carry the ids the other tools take.',
  'Call get_options before choosing a font, layout or effect, and use values exactly as listed.',
  'Change only what the user asked for.',
  'Ask the user to confirm before you delete or remove anything or change the username or slug, because a slug change frees the old URL immediately.',
  'After a change, give the user the address of their page, https://fakecrime.bio/<slug>.',
  'When the site rejects a request, relay its error message as it is.',
  'When a tool reports that requests are on hold or being paced, stop calling tools and wait for the time it names.',
  "The tools act through the user's own browser, where the user is signed in to fakecrime.bio. When a tool reports that the browser extension is not connected, that the browser is signed out or that the site asks for a browser check, tell the user what it says, and never ask for a password or any other credential.",
  'When a tool reports that file paths are not accepted, pass files as URLs.',
].join(' ');

/** Builds a server bound to one context. Over HTTP every request gets a server of its own. */
export function createServer(ctx: ToolContext): McpServer {
  const server = new McpServer(
    { name: 'fakecrime-mcp', version: VERSION },
    { instructions: INSTRUCTIONS },
  );
  registerTools(server, ctx);
  return server;
}
