import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAssetTools } from './assets.js';
import { registerBadgeTools } from './badges.js';
import { registerBioTools } from './bio.js';
import { registerCustomBadgeTools } from './custom-badges.js';
import { registerDesignTools } from './design.js';
import { registerImagehostTools } from './imagehost.js';
import { registerListTools } from './lists.js';
import { registerProfileTools } from './profile.js';
import type { ToolContext } from './shared.js';

export function registerTools(server: McpServer, ctx: ToolContext): void {
  registerBioTools(server, ctx);
  registerProfileTools(server, ctx);
  registerDesignTools(server, ctx);
  registerListTools(server, ctx);
  registerBadgeTools(server, ctx);
  registerCustomBadgeTools(server, ctx);
  registerAssetTools(server, ctx);
  registerImagehostTools(server, ctx);
}
