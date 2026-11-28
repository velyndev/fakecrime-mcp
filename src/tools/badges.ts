import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { completeOrder } from './lists.js';
import { idOf, itemId, NO_ARGUMENTS, OVERWRITE, toggle, tool, type ToolContext } from './shared.js';

const BADGES = '/api/bio/badges';

const badgeId = idOf('badge', 'badges');

export function registerBadgeTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'reorder_badges',
    {
      title: 'Reorder badges',
      description:
        "Change the display order of the badges, the small icons on the signed-in user's " +
        'fakecrime.bio page. The ids given move to the front in the order given, and every badge ' +
        'left out follows in its current order, so a partial list is enough.',
      inputSchema: z.strictObject({
        ids: z
          .array(itemId)
          .min(1)
          .describe(
            'Badge ids in the wanted order, from the badges section of `get_bio`. Hidden badges ' +
              'have a place in the order too.',
          ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ ids }) => {
      const { badges } = await ctx.client.bio();
      const order = completeOrder(badges, ids, 'badges');
      await ctx.client.send('PATCH', `${BADGES}/order`, { json: order });
      return { order };
    }),
  );

  server.registerTool(
    'set_badge_hidden',
    {
      title: 'Hide or show badge',
      description:
        "Hide a badge on the signed-in user's fakecrime.bio page, or show it again. A hidden " +
        'badge stays in the badges section of `get_bio`.',
      inputSchema: z.strictObject({
        id: badgeId,
        hidden: toggle('True hides the badge, false shows it.'),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ id, hidden }) => {
      await ctx.client.send('PATCH', `${BADGES}/${id}/status`, { json: { hidden } });
      return `Badge ${id} is now ${hidden ? 'hidden' : 'shown'}.`;
    }),
  );

  server.registerTool(
    'set_badge_color',
    {
      title: 'Set badge color',
      description:
        "Set or reset the color of a custom badge on the signed-in user's fakecrime.bio page. " +
        'Only custom badges take a color, the ones with a `custom_badge_id` in the badges ' +
        'section of `get_bio`, and the site refuses the others.',
      inputSchema: z.strictObject({
        id: badgeId,
        color: z
          .string()
          .nullable()
          .describe('Hex color in the form #rrggbb, or null to go back to the default color.'),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ id, color }) => {
      await ctx.client.send('PATCH', `${BADGES}/${id}`, { json: { color } });
      return color === null
        ? `Badge ${id} is back to its default color.`
        : `Badge ${id} is now ${color}.`;
    }),
  );

  server.registerTool(
    'sync_discord_badges',
    {
      title: 'Sync Discord badges',
      description:
        "Update the badges on the signed-in user's fakecrime.bio page from the Discord account " +
        'linked to it. The badges section of `get_bio` shows the result.',
      inputSchema: NO_ARGUMENTS,
      annotations: OVERWRITE,
    },
    tool(async () => {
      await ctx.client.send('POST', `${BADGES}/sync`);
      return 'Synced the badges with Discord.';
    }),
  );
}
