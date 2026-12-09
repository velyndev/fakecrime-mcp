import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  asStored,
  choice,
  CREATE,
  createdId,
  describeError,
  idOf,
  OVERWRITE,
  patch,
  PLAN_NOTE,
  requireChanges,
  text,
  toggle,
  tool,
  type ToolContext,
} from './shared.js';

const ALIASES = '/api/bio/profile/aliases';

const aliasId = idOf('alias', 'profile');

function pageUrl(slug: string): string {
  return `https://fakecrime.bio/${slug}`;
}

// The dashboard saves the reveal screen switch with the reveal screen's other settings, through
// /api/bio, and the positions and the watermark through /api/bio/visibility.
async function saveVisibility(ctx: ToolContext, changes: Record<string, unknown>) {
  const fields = requireChanges(changes);
  const { show_reveal_screen, ...rest } = changes;
  const saved = Object.keys(rest);
  if (saved.length > 0) {
    await ctx.client.send('PATCH', '/api/bio/visibility', { json: asStored(rest) });
  }
  if (show_reveal_screen !== undefined) {
    try {
      await ctx.client.send('PATCH', '/api/bio', { json: { show_reveal_screen } });
    } catch (error) {
      if (saved.length === 0) throw error;
      const note = `This error concerns show_reveal_screen only. Already saved: ${saved.join(', ')}.`;
      throw new Error(describeError(error, note));
    }
  }
  return `Updated ${fields.join(', ')}.`;
}

export function registerProfileTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'update_profile',
    {
      title: 'Update profile',
      description:
        "Change the profile fields of the signed-in user's fakecrime.bio page: username, slug, " +
        'description, location and how the join date is shown. Only the fields given are changed. ' +
        'The profile section of `get_bio` returns the current values. ' +
        'Changing `slug` moves the page to a new URL and frees the old one immediately, so links ' +
        'to the old address stop working and someone else can take it. To keep the old address ' +
        'working, add the new name with `add_alias` and call `swap_alias_with_slug` instead.',
      inputSchema: z
        .strictObject({
          username: text('Name shown on the page, up to 25 characters.'),
          slug: text(
            'Last part of the page address, https://fakecrime.bio/<slug>, up to 25 characters.',
          ),
          description: text(
            'Description shown on the page, up to 2000 characters and 25 lines. It takes bracket ' +
              'tags such as [b]bold[/b]; `get_options` lists them all under `text_formatting`.',
          ),
          location: text('Location shown on the page, up to 50 characters.'),
          join_date: choice('join_date', 'How the date the account was created is shown.'),
        })
        .partial(),
      annotations: OVERWRITE,
    },
    tool(async (changes) => {
      const updated = await patch(ctx, '/api/bio/profile', changes);
      if (changes.slug === undefined) return updated;
      return `${updated} The page is now at ${pageUrl(changes.slug)}.`;
    }),
  );

  server.registerTool(
    'update_visibility',
    {
      title: 'Update visibility settings',
      description:
        "Change where the view count and the user id appear on the signed-in user's fakecrime.bio " +
        'page, and turn the reveal screen and the fakecrime watermark on or off. Only the fields ' +
        'given are changed. The profile section of `get_bio` returns the current values under ' +
        `\`visibility\`. ${PLAN_NOTE}`,
      inputSchema: z
        .strictObject({
          views_position: choice('views_position', 'Where the number of page views is shown.'),
          user_id_position: choice(
            'user_id_position',
            "Where the account's numeric user id is shown.",
          ),
          show_reveal_screen: toggle(
            'Whether visitors first see the reveal screen, which they click to open the page. ' +
              'Its text and blur are set with `update_effects`.',
          ),
          hide_watermark: toggle('Whether the fakecrime watermark on the page is hidden.'),
        })
        .partial(),
      annotations: OVERWRITE,
    },
    tool((changes) => saveVisibility(ctx, changes)),
  );

  server.registerTool(
    'add_alias',
    {
      title: 'Add alias',
      description:
        "Add an alias: another name under which the signed-in user's fakecrime.bio page is " +
        'reachable, at https://fakecrime.bio/<alias>, next to its slug. Returns the id of the ' +
        'new alias. The account section of `get_bio` gives the number of aliases the account ' +
        'may have as `alias_limit`.',
      inputSchema: z.strictObject({
        alias: text('Name to add as an extra address of the page.'),
      }),
      annotations: CREATE,
    },
    tool(async ({ alias }) => {
      const id = await createdId(ctx, 'aliases', () =>
        ctx.client.send('POST', ALIASES, { json: { alias } }),
      );
      if (id !== undefined) return { id, url: pageUrl(alias) };
      return (
        `Added the alias ${alias}. The page is also reachable at ${pageUrl(alias)}. Its id ` +
        'could not be told; the profile section of `get_bio` lists the aliases with their ids.'
      );
    }),
  );

  server.registerTool(
    'rename_alias',
    {
      title: 'Rename alias',
      description:
        "Change the name of an alias of the signed-in user's fakecrime.bio page. The old name " +
        'stops leading to the page.',
      inputSchema: z.strictObject({ id: aliasId, alias: text('New name of the alias.') }),
      annotations: OVERWRITE,
    },
    tool(async ({ id, alias }) => {
      await ctx.client.send('PATCH', `${ALIASES}/${id}`, { json: { alias } });
      return `Renamed alias ${id} to ${alias}. The page is reachable at ${pageUrl(alias)}.`;
    }),
  );

  server.registerTool(
    'remove_alias',
    {
      title: 'Remove alias',
      description:
        "Remove an alias of the signed-in user's fakecrime.bio page. Its address stops leading " +
        'to the page.',
      inputSchema: z.strictObject({ id: aliasId }),
      annotations: OVERWRITE,
    },
    tool(async ({ id }) => {
      await ctx.client.send('DELETE', `${ALIASES}/${id}`);
      return `Removed alias ${id}.`;
    }),
  );

  server.registerTool(
    'swap_alias_with_slug',
    {
      title: 'Swap alias and slug',
      description:
        "Make an alias the slug of the signed-in user's fakecrime.bio page. This changes the " +
        "page's main URL to https://fakecrime.bio/<alias>. The former slug becomes an alias, so " +
        'the old address keeps leading to the page.',
      inputSchema: z.strictObject({ id: aliasId }),
      // Repeating the call can swap the two names back.
      annotations: { ...OVERWRITE, idempotentHint: false },
    },
    tool(async ({ id }) => {
      // The names are read before the swap. A read that failed afterwards would report a finished
      // swap as an error, and repeating the call could swap back.
      const { slug, aliases } = await ctx.client.bio();
      const alias = aliases.find((candidate) => String(candidate.id) === String(id));
      if (!alias) {
        throw new Error(
          `There is no alias with id ${id}. The profile section of \`get_bio\` lists the aliases.`,
        );
      }

      await ctx.client.send('POST', `${ALIASES}/${id}/swap`);
      return `The page is now at ${pageUrl(alias.name)}. Its former slug, ${slug}, is now an alias.`;
    }),
  );
}
