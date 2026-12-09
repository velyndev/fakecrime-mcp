import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { RequestBody } from '../fakecrime/client.js';
import type { ItemId } from '../fakecrime/types.js';
import { describeSource, loadFile, type FileKind } from '../files.js';
import {
  choice,
  color,
  CREATE,
  createdId,
  idOf,
  itemId,
  itemOf,
  OVERWRITE,
  requireChanges,
  text,
  toggle,
  tool,
  type ToolContext,
} from './shared.js';

export const ROUTES = {
  links: '/api/bio/links',
  showcases: '/api/bio/showcases',
  tags: '/api/bio/tags',
  songs: '/api/bio/music',
};

type List = keyof typeof ROUTES;

const listName = z
  .enum(['links', 'showcases', 'tags', 'songs'])
  .describe('The list the item is in.');

const idInSection = itemId.describe(
  'Id of the item, from the section of `get_bio` with the same name as `list`.',
);

// Each link type keeps its value in a field of its own. The tools take a single `value` and pick
// the field here, so a call cannot name one type and fill in the field of another. That is also
// why the type is a closed set: a type without a known field could not be sent.
const LINK_TYPES = ['URL', 'Copyable Text', 'Email'] as const;
const LINK_VALUE_FIELD = { URL: 'url', 'Copyable Text': 'copyable_text', Email: 'email' };
const NO_LINK_VALUE = { url: '', copyable_text: '', email: '' };

// The site takes a link or a showcase only as a whole: an update that leaves a field out is
// refused, and the refusal does not say which field is missing. So every item update is the
// current item with the changes laid over it, and a value that is not set goes as "", which is
// how the dashboard sends it.
const ITEM_FIELDS = {
  links: [
    'icon',
    'style',
    'title',
    'description',
    'color',
    'type',
    'url',
    'copyable_text',
    'email',
  ],
  showcases: ['type', 'content', 'title'],
  tags: ['tag', 'color'],
  songs: ['name', 'url'],
};

const WHOLE_NOTE =
  'Only the fields given change. The site takes an item only as a whole, so the tool reads the ' +
  'item first and sends it back with the changes.';

const linkType = z
  .enum(LINK_TYPES)
  .describe(
    'What a click on the link does: URL opens `value`, Copyable Text copies it, Email writes to ' +
      'it. These are the `link_type` values from `get_options`.',
  );

const linkValue = text(
  'The address to open for type URL, the text to copy for Copyable Text, or the email address ' +
    'for Email. Text to copy and email addresses take up to 100 characters.',
);

const link = z
  .strictObject({
    icon: choice(
      'link_icon',
      'Platform whose icon the link shows, for example GitHub, Discord, Spotify or Website.',
    ),
    style: choice('link_style', 'How the link is drawn.'),
    title: text('Title of the link, up to 75 characters.'),
    description: text('Text shown with the title, up to 150 characters.'),
    color: color('Color of the link.'),
  })
  .partial();

const showcase = z.strictObject({
  type: choice(
    'showcase_type',
    'What the showcase embeds, for example Discord Presence, Spotify Track or YouTube.',
  ),
  content: text(
    'What the type points at: the Discord user id for Discord Presence, the invite code for ' +
      'Discord Server Invite, and for every other type the URL of the track, album, playlist, ' +
      'artist or video. Up to 1500 characters.',
  ),
  title: text('Heading of the showcase, up to 75 characters.'),
});

const song = z.strictObject({
  name: text('Title of the song, up to 100 characters.'),
  url: text('Link shown with the song, for example its page on a streaming service.'),
});

const tag = z.strictObject({
  tag: text('Text of the tag, up to 50 characters.'),
  color: text(
    'Color of the tag: a hex color in the form #rrggbb, or an empty string to use the theme ' +
      'color of the page.',
  ),
});

/**
 * Builds the complete id list an order route expects from a partial one: the given ids first,
 * then every other item in its current order.
 */
export function completeOrder(
  items: readonly { id: ItemId }[],
  first: readonly ItemId[],
  section: string,
): ItemId[] {
  const remaining = new Map(items.map(({ id }) => [String(id), id]));
  const ordered: ItemId[] = [];
  for (const key of new Set(first.map(String))) {
    const id = remaining.get(key);
    if (id === undefined) {
      throw new Error(
        `There is no item with id ${key} in ${section}. ` +
          `The ${section} section of \`get_bio\` lists the current ids.`,
      );
    }
    ordered.push(id);
    remaining.delete(key);
  }
  return [...ordered, ...remaining.values()];
}

function whole(list: List, item: object): Record<string, unknown> {
  const values = item as Record<string, unknown>;
  const body = Object.fromEntries(ITEM_FIELDS[list].map((field) => [field, values[field] ?? '']));
  // The site keeps the address of an Email link in `url`, takes it back in `email` only, and
  // refuses it in `url` for not being a web address.
  const storedEmailLink = list === 'links' && body.type === 'Email' && body.email === '';
  return storedEmailLink ? { ...body, url: '', email: body.url } : body;
}

function textParts(fields: Record<string, unknown>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    if (value !== undefined) form.append(name, String(value));
  }
  return form;
}

async function attachFile(
  ctx: ToolContext,
  form: FormData,
  part: string,
  source: string | undefined,
  kind: FileKind,
): Promise<void> {
  if (source === undefined) return;
  const { blob, name } = await loadFile(source, kind, ctx.allowLocalFiles);
  form.append(part, blob, name);
}

async function add(ctx: ToolContext, list: List, body: RequestBody) {
  const id = await createdId(ctx, list, () => ctx.client.send('POST', ROUTES[list], body));
  if (id !== undefined) return { id };
  return (
    'Added, but the new item could not be told apart from the others, so its id is not known. ' +
    `The ${list} section of \`get_bio\` lists the items with their ids.`
  );
}

/** Sends the item with `changes` laid over it. `also` goes along without counting as a change. */
async function update(
  ctx: ToolContext,
  list: List,
  id: ItemId,
  changes: Record<string, unknown>,
  also: Record<string, unknown> = {},
): Promise<string> {
  const fields = requireChanges(changes, 'field besides `id`');
  const item = itemOf<{ id: ItemId }>((await ctx.client.bio())[list], id, list);
  const json = { ...whole(list, item), ...also, ...changes };
  await ctx.client.send('PATCH', `${ROUTES[list]}/${id}`, { json });
  return `Updated ${fields.join(', ')} of item ${id} in ${list}.`;
}

export function registerListTools(server: McpServer, ctx: ToolContext): void {
  const sourceHelp = describeSource(ctx.allowLocalFiles);

  server.registerTool(
    'add_link',
    {
      title: 'Add link',
      description:
        "Add a link to the signed-in user's fakecrime.bio page: an icon or button that opens a " +
        'URL, copies a text or starts an email. The new link goes to the front of the list. ' +
        'Returns its id. Free accounts hold up to 5 links and premium accounts 50, and the ' +
        'site refuses more.',
      inputSchema: z.strictObject({
        type: linkType.default('URL'),
        value: linkValue,
        ...link.shape,
        icon: link.shape.icon.default('Website'),
        style: link.shape.style.default('Icon'),
        custom_icon_source: text(
          `Image to show in place of the platform icon. ${sourceHelp}`,
        ).optional(),
      }),
      annotations: CREATE,
    },
    tool(async ({ type, value, custom_icon_source, ...fields }) => {
      const form = textParts(whole('links', { ...fields, type, [LINK_VALUE_FIELD[type]]: value }));
      await attachFile(ctx, form, 'custom_icon', custom_icon_source, 'image');
      return add(ctx, 'links', { form });
    }),
  );

  server.registerTool(
    'update_link',
    {
      title: 'Update link',
      description:
        `Change a link on the signed-in user's fakecrime.bio page. ${WHOLE_NOTE} To change ` +
        'what the link does, pass `type` and `value` together.',
      inputSchema: z.strictObject({
        id: idOf('link', 'links'),
        type: linkType.optional(),
        value: linkValue.optional(),
        ...link.shape,
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ id, type, value, ...fields }) => {
      if (type === undefined && value === undefined) return update(ctx, 'links', id, fields);
      if (type === undefined || value === undefined) {
        throw new Error(
          '`type` and `value` belong together. Pass both; the links section of `get_bio` has ' +
            'the current type.',
        );
      }
      const changes = { ...fields, type, [LINK_VALUE_FIELD[type]]: value };
      return update(ctx, 'links', id, changes, NO_LINK_VALUE);
    }),
  );

  server.registerTool(
    'add_showcase',
    {
      title: 'Add showcase',
      description:
        "Add a showcase to the signed-in user's fakecrime.bio page: an embedded card for a " +
        'Discord server or profile, or for a song, album, playlist, artist or video. The new ' +
        'showcase goes to the front of the list. Returns its id. Free accounts hold 1 showcase ' +
        'and premium accounts 10, and the site refuses more.',
      inputSchema: showcase.partial({ title: true }),
      annotations: CREATE,
    },
    tool((fields) => add(ctx, 'showcases', { json: whole('showcases', fields) })),
  );

  server.registerTool(
    'update_showcase',
    {
      title: 'Update showcase',
      description: `Change a showcase on the signed-in user's fakecrime.bio page. ${WHOLE_NOTE}`,
      inputSchema: z.strictObject({
        id: idOf('showcase', 'showcases'),
        ...showcase.partial().shape,
      }),
      annotations: OVERWRITE,
    },
    tool(({ id, ...fields }) => update(ctx, 'showcases', id, fields)),
  );

  server.registerTool(
    'add_tag',
    {
      title: 'Add tag',
      description:
        "Add a tag, a short label shown on the signed-in user's fakecrime.bio page. The new " +
        'tag goes to the front of the list. Returns its id. Free accounts hold up to 5 tags and ' +
        'premium accounts 25, and the site refuses more.',
      inputSchema: tag.partial({ color: true }),
      annotations: CREATE,
    },
    tool((fields) => add(ctx, 'tags', { json: fields })),
  );

  server.registerTool(
    'update_tag',
    {
      title: 'Update tag',
      description:
        "Change the text or the color of a tag on the signed-in user's fakecrime.bio page. " +
        WHOLE_NOTE,
      inputSchema: z.strictObject({ id: idOf('tag', 'tags'), ...tag.partial().shape }),
      annotations: OVERWRITE,
    },
    tool(({ id, ...fields }) => update(ctx, 'tags', id, fields)),
  );

  server.registerTool(
    'add_song',
    {
      title: 'Add song',
      description:
        "Add a song to the music player of the signed-in user's fakecrime.bio page by uploading " +
        'its audio file. The new song goes to the front of the list. Returns its id. Free ' +
        'accounts hold 1 song and premium accounts 10, and the site refuses more.',
      inputSchema: song.partial({ url: true }).extend({
        audio_source: text(`The audio file of the song. ${sourceHelp}`),
        cover_source: text(`Cover image of the song. ${sourceHelp}`).optional(),
        background_source: text(`Background image or video of the song. ${sourceHelp}`).optional(),
      }),
      annotations: CREATE,
    },
    tool(async ({ name, url, audio_source, cover_source, background_source }) => {
      const form = textParts({ name, url });
      await attachFile(ctx, form, 'audio', audio_source, 'audio');
      await attachFile(ctx, form, 'cover', cover_source, 'image');
      await attachFile(ctx, form, 'background', background_source, 'imageOrVideo');
      return add(ctx, 'songs', { form });
    }),
  );

  server.registerTool(
    'update_song',
    {
      title: 'Update song',
      description:
        "Change the name or link of a song on the signed-in user's fakecrime.bio page. " +
        `${WHOLE_NOTE} Its files are replaced with \`upload_song_file\`.`,
      inputSchema: z.strictObject({ id: idOf('song', 'songs'), ...song.partial().shape }),
      annotations: OVERWRITE,
    },
    tool(({ id, ...fields }) => update(ctx, 'songs', id, fields)),
  );

  server.registerTool(
    'remove_item',
    {
      title: 'Remove item',
      description:
        "Permanently delete a link, showcase, tag or song from the signed-in user's " +
        'fakecrime.bio page. To take an item off the page and keep it, use `set_item_hidden`.',
      inputSchema: z.strictObject({ list: listName, id: idInSection }),
      annotations: OVERWRITE,
    },
    tool(async ({ list, id }) => {
      await ctx.client.send('DELETE', `${ROUTES[list]}/${id}`);
      return `Removed item ${id} from ${list}.`;
    }),
  );

  server.registerTool(
    'set_item_hidden',
    {
      title: 'Hide or show item',
      description:
        "Hide a link, showcase, tag or song on the signed-in user's fakecrime.bio page without " +
        'deleting it, or show it again.',
      inputSchema: z.strictObject({
        list: listName,
        id: idInSection,
        hidden: toggle('True hides the item, false shows it.'),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ list, id, hidden }) => {
      await ctx.client.send('PATCH', `${ROUTES[list]}/${id}/status`, { json: { hidden } });
      return `Item ${id} in ${list} is now ${hidden ? 'hidden' : 'shown'}.`;
    }),
  );

  server.registerTool(
    'reorder_items',
    {
      title: 'Reorder items',
      description:
        "Change the display order of the links, showcases, tags or songs on the signed-in user's " +
        'fakecrime.bio page. The ids given move to the front in the order given, and every item ' +
        'left out follows in its current order, so a partial list is enough.',
      inputSchema: z.strictObject({
        list: listName,
        ids: z
          .array(itemId)
          .min(1)
          .describe(
            'Ids in the wanted order, from the section of `get_bio` with the same name as ' +
              '`list`. Hidden items have a place in the order too.',
          ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ list, ids }) => {
      const bio = await ctx.client.bio();
      const order = completeOrder(bio[list], ids, list);
      await ctx.client.send('PATCH', `${ROUTES[list]}/order`, { json: order });
      return { order };
    }),
  );
}
