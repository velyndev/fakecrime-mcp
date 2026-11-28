import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { LayoutError } from '../fakecrime/errors.js';
import { findObjects, findProp } from '../fakecrime/flight.js';
import type { ItemId } from '../fakecrime/types.js';
import { describeSource } from '../files.js';
import { uploadFile } from './assets.js';
import {
  CREATE,
  itemId,
  newId,
  NO_ARGUMENTS,
  OVERWRITE,
  READ_ONLY,
  text,
  tool,
  type ToolContext,
} from './shared.js';

const PAGES = '/bio/badges/custom';
const ROUTES = '/api/bio/badges/custom';

const OWNER_ONLY = 'Only the owner of the badge can do this, and the site says so otherwise.';

// A custom badge has two ids, and each tool takes one of them. The names keep them apart in what
// the tools return as well: `custom_badge_id` is the badge, `entry_id` is one user's copy of it.
const customBadgeId = itemId.describe(
  'Id of the custom badge itself: `custom_badge_id` in `get_custom_badges`. It is not the ' +
    '`entry_id`, the id that `set_badge_hidden`, `set_badge_color` and `reorder_badges` take.',
);

type Row = Record<string, unknown>;

function entry(row: Row) {
  return {
    entry_id: row.id,
    custom_badge_id: row.customBadgeId,
    name: row.badge,
    icon: row.customBadgeIcon,
    color: row.color,
    hidden: row.hidden,
    owned: !row.owner,
    created_at: row.createdAt,
    received_at: row.receivedAt,
  };
}

function holder(row: Row) {
  return {
    entry_id: row.id,
    username: row.username,
    slug: row.slug,
    owner: row.owner,
    you: row.viewer,
    added_at: row.addedAt,
  };
}

/** What the page of a custom badge carries: the badge with its users, and the icon where shown. */
async function readBadge(ctx: ToolContext, id: ItemId) {
  const payload = await ctx.client.page(`${PAGES}/${id}`);
  const [badge] = findObjects(payload, (row) => 'isOwner' in row && Array.isArray(row.users));
  if (!badge) {
    throw new Error(
      `The page of custom badge ${id} shows no badge. Check the id against ` +
        '`get_custom_badges`. If the badge is listed there, fakecrime.bio has changed and ' +
        'fakecrime-mcp needs an update.',
    );
  }
  const [settings] = findObjects(payload, (row) => 'customBadgeId' in row && 'icon' in row);
  return { badge, icon: settings?.icon, users: badge.users as (Row & { id: ItemId })[] };
}

export function registerCustomBadgeTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'get_custom_badges',
    {
      title: 'Get custom badges',
      description:
        'List the custom badges of the signed-in fakecrime.bio user: badges with a name and an ' +
        'icon of their own, which their owner can give to other users. `owned` tells whether ' +
        'the user owns a badge or was given it. Every badge comes with two ids. `entry_id` is ' +
        "the badge on the user's own page, the id that `set_badge_hidden`, `set_badge_color` " +
        'and `reorder_badges` take. `custom_badge_id` is the badge itself, the id that ' +
        '`get_custom_badge` and the other custom badge tools take.',
      inputSchema: NO_ARGUMENTS,
      annotations: READ_ONLY,
    },
    tool(async () => {
      const payload = await ctx.client.page(PAGES);
      if (!findProp(payload, 'owned', Array.isArray)) throw new LayoutError(PAGES, 'owned');
      // Badges the user was given can sit in a list of their own next to `owned`.
      return findObjects(payload, (row) => 'customBadgeId' in row && 'badge' in row).map(entry);
    }),
  );

  server.registerTool(
    'get_custom_badge',
    {
      title: 'Get custom badge',
      description:
        'Read one custom badge of fakecrime.bio: its name, its icon and the users who have it. ' +
        '`owned` tells whether the signed-in user is its owner. Every user comes with an ' +
        '`entry_id`, the id that `remove_custom_badge_user` takes. `owner` marks the owner of ' +
        'the badge among the users and `you` marks the signed-in user.',
      inputSchema: z.strictObject({ custom_badge_id: customBadgeId }),
      annotations: READ_ONLY,
    },
    tool(async ({ custom_badge_id }) => {
      const { badge, icon, users } = await readBadge(ctx, custom_badge_id);
      return {
        custom_badge_id: badge.customBadgeId,
        name: badge.badgeName,
        icon,
        owned: badge.isOwner,
        users: users.map(holder),
      };
    }),
  );

  server.registerTool(
    'rename_custom_badge',
    {
      title: 'Rename custom badge',
      description: `Change the name of a custom badge on fakecrime.bio. ${OWNER_ONLY}`,
      inputSchema: z.strictObject({
        custom_badge_id: customBadgeId,
        name: text(
          'New name of the badge, up to 32 characters. The site refuses the names of its own ' +
            'badges.',
        ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ custom_badge_id, name }) => {
      await ctx.client.send('PATCH', `${ROUTES}/${custom_badge_id}`, { json: { name } });
      return `Custom badge ${custom_badge_id} is now named ${name}.`;
    }),
  );

  server.registerTool(
    'upload_custom_badge_icon',
    {
      title: 'Upload custom badge icon',
      description:
        'Upload an image as the icon of a custom badge on fakecrime.bio. It replaces the icon ' +
        `that is there. ${OWNER_ONLY}`,
      inputSchema: z.strictObject({
        custom_badge_id: customBadgeId,
        source: text(
          'The icon: a png, jpg, jpeg, gif or webp image of up to 2 MB. ' +
            describeSource(ctx.allowLocalFiles),
        ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ custom_badge_id, source }) => {
      const path = `${ROUTES}/${custom_badge_id}/icon`;
      const url = await uploadFile(ctx, path, source, 'badgeIcon');
      return url === undefined ? 'Uploaded. `get_custom_badge` has the new icon.' : { url };
    }),
  );

  server.registerTool(
    'remove_custom_badge_icon',
    {
      title: 'Remove custom badge icon',
      description: `Remove the icon of a custom badge on fakecrime.bio. ${OWNER_ONLY}`,
      inputSchema: z.strictObject({ custom_badge_id: customBadgeId }),
      annotations: OVERWRITE,
    },
    tool(async ({ custom_badge_id }) => {
      await ctx.client.send('DELETE', `${ROUTES}/${custom_badge_id}/icon`);
      return `Removed the icon of custom badge ${custom_badge_id}.`;
    }),
  );

  server.registerTool(
    'add_custom_badge_user',
    {
      title: 'Give custom badge to user',
      description:
        'Give a custom badge to another fakecrime.bio user. The badge stays hidden on their ' +
        'page until they show it themselves. A badge holds up to 10 users, and the site ' +
        `refuses more. Returns the entry id of the user. ${OWNER_ONLY}`,
      inputSchema: z.strictObject({
        custom_badge_id: customBadgeId,
        slug: text(
          'Slug of the user who gets the badge: the last part of their page address, ' +
            'https://fakecrime.bio/<slug>.',
        ),
      }),
      annotations: CREATE,
    },
    tool(async ({ custom_badge_id, slug }) => {
      const { users: before } = await readBadge(ctx, custom_badge_id);
      await ctx.client.send('POST', `${ROUTES}/${custom_badge_id}/users`, {
        json: { address: slug },
      });
      // The site answers without an id. A read that fails now must not make the finished call an
      // error, or the model would give the badge a second time.
      const after = await readBadge(ctx, custom_badge_id).then(
        ({ users }) => users,
        () => [],
      );
      const entry = newId(before, after);
      return (
        `Gave custom badge ${custom_badge_id} to ${slug}. The badge stays hidden on their page ` +
        'until they show it. ' +
        (entry === undefined
          ? 'Their entry id could not be told; `get_custom_badge` lists the users with theirs.'
          : `Their entry id is ${entry}.`)
      );
    }),
  );

  server.registerTool(
    'remove_custom_badge_user',
    {
      title: 'Remove user from custom badge',
      description:
        'Take a custom badge on fakecrime.bio away from a user who has it. The owner of the ' +
        'badge can remove any user. A user who was given the badge can remove their own entry, ' +
        'which takes the badge off their page. They cannot undo that themselves: only the ' +
        'owner can give the badge back.',
      inputSchema: z.strictObject({
        custom_badge_id: customBadgeId,
        entry_id: itemId.describe(
          'Entry of the user to remove: the `entry_id` of that user in `get_custom_badge`. It ' +
            'is not the `custom_badge_id`.',
        ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ custom_badge_id, entry_id }) => {
      await ctx.client.send('DELETE', `${ROUTES}/${custom_badge_id}/users/${entry_id}`);
      return `Removed entry ${entry_id} from custom badge ${custom_badge_id}.`;
    }),
  );
}
