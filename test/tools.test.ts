import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../src/fakecrime/errors.js';
import { OPTIONS_SNAPSHOT } from '../src/fakecrime/reference.js';
import { groupBio, SECTIONS } from '../src/tools/bio.js';
import { tool } from '../src/tools/shared.js';
import {
  flightResponse,
  loginRedirect,
  redirectedPage,
  sampleBio,
  sampleOptions,
} from './fixtures.js';
import { call, connect } from './harness.js';

const customizationPage = () => flightResponse({ defaults: sampleBio, options: sampleOptions });
const pageWithoutOptions = () => flightResponse({ defaults: sampleBio });

describe('get_bio', () => {
  it('returns every section by default', async () => {
    const { client } = await connect(customizationPage);
    const { isError, text } = await call(client, 'get_bio');
    const bio = JSON.parse(text);

    expect(isError).toBe(false);
    expect(Object.keys(bio)).toEqual([...SECTIONS]);
    expect(bio.profile).toMatchObject({ username: 'Moth', aliases: [{ id: 7, name: 'lamp' }] });
    expect(bio.design).toMatchObject({ layout: 'Default', box_opacity: '80' });
    expect(bio.metadata.embed).toEqual(sampleBio.embed);
    expect(bio.songs).toMatchObject({ track_player: 'Top Bar', songs: sampleBio.songs });
    expect(bio.badges).toEqual(sampleBio.badges);
    expect(bio.account).toMatchObject({ id: 4182, has_premium: true });
  });

  it('returns only the requested sections', async () => {
    const { client } = await connect(customizationPage);
    const { text } = await call(client, 'get_bio', { sections: ['links', 'assets'] });

    expect(JSON.parse(text)).toEqual({ links: sampleBio.links, assets: sampleBio.assets });
  });

  it('refuses a section that does not exist', async () => {
    const { client } = await connect(customizationPage);
    const { isError } = await call(client, 'get_bio', { sections: ['friends'] });

    expect(isError).toBe(true);
  });

  it('tells the user to sign in when the browser was sent to the login page', async () => {
    const { client } = await connect(loginRedirect);
    const { isError, text } = await call(client, 'get_bio');

    expect(isError).toBe(true);
    expect(text).toContain('Sign in to fakecrime.bio in the browser');
  });
});

describe('with a signed-out browser', () => {
  it.each(['get_bio', 'get_options', 'get_imagehost_config'])(
    '%s tells the user to sign in, not that the site changed',
    async (name) => {
      const { client } = await connect(() => redirectedPage());
      const { isError, text } = await call(client, name);

      expect(isError).toBe(true);
      expect(text).toContain('The browser is signed out of fakecrime.bio.');
      expect(text).not.toContain('does not carry');
    },
  );
});

describe('groupBio', () => {
  it('places every known field in a section', () => {
    expect(groupBio(sampleBio)).not.toHaveProperty('other');
  });

  it('keeps fields it does not know under other, unless sections were chosen', () => {
    const bio = { ...sampleBio, box_glow: '12' };

    expect(groupBio(bio).other).toEqual({ box_glow: '12' });
    expect(groupBio(bio, ['design'])).not.toHaveProperty('other');
  });
});

async function options(respond: () => Response) {
  const { client } = await connect(respond);
  const { isError, text } = await call(client, 'get_options');
  return { isError, text, ...JSON.parse(text) };
}

describe('get_options', () => {
  it('returns the lists of the site under field names, with limits and formatting', async () => {
    const { isError, choices, from_site, limits, text_formatting } =
      await options(customizationPage);

    expect(isError).toBe(false);
    expect(choices).toMatchObject({
      layout: ['Default', 'Simple', 'Split'],
      border_style: ['Dashed', 'Solid'],
      avatar_decoration: ['None', 'Moon Halo'],
    });
    expect(from_site).toEqual([
      'embed_image_size',
      'background_size',
      'link_style',
      'link_type',
      'track_playback_mode',
      'track_cover_animation',
      'track_player',
      'box_tilt',
      'box_tilt_area',
      'parallax',
      'border_style',
      'border_animation',
      'layout',
      'alignment',
      'placement',
      'page_enter_animation',
      'page_overlay',
      'page_overlay_area',
      'username_sparkles',
      'cursor',
      'cursor_trail',
      'click_effect',
      'click_sound',
      'avatar_decoration',
      'page_title_animation',
      'username_animation',
      'showcase_type',
      'join_date',
      'views_position',
      'user_id_position',
    ]);
    expect(limits.text.description).toBe('2000 characters, 25 lines');
    expect(limits.numbers.box_width).toBe('400 to 1800');
    expect(limits.numbers.border_animation_speed).toBe('1 to 10');
    expect(limits.premium_only).toContain('page_overlay');
    expect(text_formatting.tags).toContain('[b]Bold[/b]');
  });

  it('files a list the site names differently under the field it belongs to', async () => {
    const { choices } = await options(customizationPage);

    expect(choices).toMatchObject({
      track_player: ['None', 'Top Bar'],
      track_playback_mode: ['Normal', 'Shuffle'],
      track_cover_animation: ['None', 'Spin'],
      username_sparkles: ['None', 'White'],
    });
    for (const siteName of ['music_player', 'music_playback_mode', 'sparkles']) {
      expect(choices).not.toHaveProperty(siteName);
    }
  });

  it('returns the one list of positions under both settings that use it', async () => {
    const { choices } = await options(customizationPage);

    expect(choices.views_position).toEqual(['Hidden', 'Box Top Right']);
    expect(choices.user_id_position).toEqual(['Hidden', 'Box Top Right']);
    expect(choices).not.toHaveProperty('pill_position');
  });

  it('takes the lists whose site names already match their fields', async () => {
    const { choices } = await options(customizationPage);

    expect(choices).toMatchObject({
      username_animation: ['None', 'Shine'],
      showcase_type: ['Discord Presence', 'Spotify Track'],
      join_date: ['Hidden', 'Year'],
    });
  });

  it('lists the value the site takes where its label differs', async () => {
    const { choices, text } = await options(customizationPage);

    expect(choices.page_overlay_area).toEqual(['Full Page', 'Background']);
    expect(text).not.toContain('Background Only');
  });

  it('keeps the built-in list where the site provides none', async () => {
    const { choices, from_site } = await options(customizationPage);

    for (const builtIn of ['font', 'link_icon', 'imagehost_domain']) {
      expect(choices[builtIn], builtIn).toEqual(OPTIONS_SNAPSHOT[builtIn]);
      expect(from_site).not.toContain(builtIn);
    }
  });

  it('returns a list it has no field for under the converted name', async () => {
    const { choices, from_site } = await options(() =>
      flightResponse({
        defaults: sampleBio,
        options: { ...sampleOptions, badgeShape: { Round: 'Round', Square: 'Square' } },
      }),
    );

    expect(choices.badge_shape).toEqual(['Round', 'Square']);
    expect(from_site).toContain('badge_shape');
  });

  it('falls back to the snapshot when the page has no options', async () => {
    const { choices, from_site } = await options(pageWithoutOptions);

    expect(from_site).toEqual([]);
    expect(choices).toEqual(OPTIONS_SNAPSHOT);
  });

  it('does not hide a login problem behind the snapshot', async () => {
    const { client } = await connect(loginRedirect);
    expect((await call(client, 'get_options')).isError).toBe(true);
  });
});

describe('lists that descriptions point to in get_options', () => {
  async function namedLists(client: Client): Promise<string[]> {
    const { tools } = await client.listTools();
    const mentions = JSON.stringify(tools).matchAll(/`(\w+)` values from `get_options`/g);
    return [...new Set([...mentions].map(([, name]) => name ?? ''))];
  }

  it('are all returned when the site provides its lists', async () => {
    const { client } = await connect(customizationPage);
    const { choices } = JSON.parse((await call(client, 'get_options')).text);
    const named = await namedLists(client);

    expect(named).toHaveLength(33);
    expect(named.filter((name) => !(name in choices))).toEqual([]);
  });

  it('are in the built-in copy too, except the one that depends on the account', async () => {
    const { client } = await connect(pageWithoutOptions);
    const { choices } = JSON.parse((await call(client, 'get_options')).text);
    const named = await namedLists(client);

    expect(named.filter((name) => !(name in choices))).toEqual(['avatar_decoration']);
  });
});

const READ_ONLY = { readOnlyHint: true, openWorldHint: true };
const CREATE = { destructiveHint: false, idempotentHint: false, openWorldHint: true };
const OVERWRITE = { destructiveHint: true, idempotentHint: true, openWorldHint: true };

const TOOLS: Record<string, object> = {
  get_bio: READ_ONLY,
  get_options: READ_ONLY,
  get_views: READ_ONLY,
  update_profile: OVERWRITE,
  update_visibility: OVERWRITE,
  add_alias: CREATE,
  rename_alias: OVERWRITE,
  remove_alias: OVERWRITE,
  swap_alias_with_slug: { destructiveHint: true, idempotentHint: false, openWorldHint: true },
  update_design: OVERWRITE,
  update_effects: OVERWRITE,
  update_metadata: OVERWRITE,
  update_music_player: OVERWRITE,
  add_link: CREATE,
  update_link: OVERWRITE,
  add_showcase: CREATE,
  update_showcase: OVERWRITE,
  add_tag: CREATE,
  update_tag: OVERWRITE,
  add_song: CREATE,
  update_song: OVERWRITE,
  remove_item: OVERWRITE,
  set_item_hidden: OVERWRITE,
  reorder_items: OVERWRITE,
  reorder_badges: OVERWRITE,
  set_badge_hidden: OVERWRITE,
  set_badge_color: OVERWRITE,
  sync_discord_badges: OVERWRITE,
  get_custom_badges: READ_ONLY,
  get_custom_badge: READ_ONLY,
  rename_custom_badge: OVERWRITE,
  upload_custom_badge_icon: OVERWRITE,
  remove_custom_badge_icon: OVERWRITE,
  add_custom_badge_user: CREATE,
  remove_custom_badge_user: OVERWRITE,
  upload_asset: OVERWRITE,
  remove_asset: OVERWRITE,
  upload_link_icon: OVERWRITE,
  remove_link_icon: OVERWRITE,
  upload_song_file: OVERWRITE,
  remove_song_file: OVERWRITE,
  get_imagehost_config: READ_ONLY,
  update_imagehost_config: OVERWRITE,
  upload_to_imagehost: CREATE,
  list_imagehost_uploads: READ_ONLY,
  delete_imagehost_upload: OVERWRITE,
};

describe('tool listing', () => {
  it('offers 46 tools', () => {
    expect(Object.keys(TOOLS)).toHaveLength(46);
  });

  it('offers exactly the known tools', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();

    expect(tools.map((listed) => listed.name)).toEqual(Object.keys(TOOLS));
  });

  it.each(Object.entries(TOOLS))(
    '%s is annotated, titled and described, down to each argument',
    async (name, annotations) => {
      const { client } = await connect();
      const { tools } = await client.listTools();
      const listed = tools.find((candidate) => candidate.name === name);

      expect(listed?.annotations).toEqual(annotations);
      expect(listed?.title).toBeTruthy();
      expect(listed?.description).toBeTruthy();
      for (const [argument, schema] of Object.entries(listed?.inputSchema.properties ?? {})) {
        expect(schema, argument).toHaveProperty('description');
      }
    },
  );
});

describe('unknown arguments', () => {
  it('fail a call instead of being dropped', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'update_design', {
      box_opacty: 80,
      layout: 'Split',
    });

    expect(isError).toBe(true);
    expect(text).toContain('Unrecognized key: "box_opacty"');
    expect(requests).toEqual([]);
  });

  it.each(Object.keys(TOOLS))('%s refuses them, in its schema and when called', async (name) => {
    const { client, requests } = await connect();
    const { tools } = await client.listTools();
    const { isError, text } = await call(client, name, { no_such_argument: true });

    expect(tools.find((listed) => listed.name === name)?.inputSchema).toMatchObject({
      additionalProperties: false,
    });
    expect(isError).toBe(true);
    expect(text).toContain('no_such_argument');
    expect(requests).toEqual([]);
  });
});

describe('tool', () => {
  it('renders objects as indented JSON, strings as they are and nothing as Done.', async () => {
    expect(await tool(() => ({ id: 3 }))()).toEqual({
      content: [{ type: 'text', text: '{\n  "id": 3\n}' }],
    });
    expect(await tool(() => 'Saved.')()).toEqual({ content: [{ type: 'text', text: 'Saved.' }] });
    expect(await tool(async () => {})()).toEqual({ content: [{ type: 'text', text: 'Done.' }] });
  });

  it('passes its arguments to the handler', async () => {
    const result = await tool((args: { tag: string }) => args.tag.toUpperCase())({ tag: 'night' });
    expect(result.content).toEqual([{ type: 'text', text: 'NIGHT' }]);
  });

  it('reports an API error with its code and the message of the site', async () => {
    const failing = tool(() => {
      throw new ApiError(403, 'limitReached', 'You have reached the link limit of your plan.');
    });

    expect(await failing()).toEqual({
      isError: true,
      content: [
        {
          type: 'text',
          text: 'fakecrime.bio rejected the request (limitReached): You have reached the link limit of your plan.',
        },
      ],
    });
  });

  it.each([
    ['required', 'This field is required.'],
    ['select', 'Choose one of the options.'],
  ])('adds to a 422 (%s) that the site names no field, and invents none', async (code, message) => {
    const failing = tool(() => {
      throw new ApiError(422, code, message);
    });

    expect(await failing()).toEqual({
      isError: true,
      content: [
        {
          type: 'text',
          text: `fakecrime.bio rejected the request (${code}): ${message} The site does not say which field this is about.`,
        },
      ],
    });
  });

  it('reports any other error by its message', async () => {
    const failing = tool(() => {
      throw new Error('The file is larger than 1 MB.');
    });

    expect(await failing()).toEqual({
      isError: true,
      content: [{ type: 'text', text: 'The file is larger than 1 MB.' }],
    });
  });
});
