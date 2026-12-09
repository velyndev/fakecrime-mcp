import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { describe, expect, it } from 'vitest';
import { OPTIONS_SNAPSHOT } from '../src/fakecrime/reference.js';
import { groupBio, type Section } from '../src/tools/bio.js';
import { sampleBio } from './fixtures.js';
import { call, connect, done, FIELD_NOT_NAMED, invalid, withBio } from './harness.js';

const UPDATE_TOOLS = ['update_design', 'update_effects', 'update_metadata', 'update_music_player'];

async function describedArguments(client: Client, name: string) {
  const { tools } = await client.listTools();
  const properties = tools.find((listed) => listed.name === name)?.inputSchema.properties ?? {};
  return properties as Record<string, { description: string }>;
}

function sectionFields(section: Section): string[] {
  return Object.keys(groupBio(sampleBio, [section])[section] as object);
}

describe('update_design', () => {
  it('sends numbers as strings and everything else as given', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'update_design', {
      layout: 'Split',
      theme_color: '#a8cbe6',
      icon_glow: false,
      box_opacity: 80,
      box_width: 570,
    });

    expect(isError).toBe(false);
    expect(text).toBe('Updated layout, theme_color, icon_glow, box_opacity, box_width.');
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/bio',
        body: {
          layout: 'Split',
          theme_color: '#a8cbe6',
          icon_glow: false,
          box_opacity: '80',
          box_width: '570',
        },
      },
    ]);
  });

  it('leaves it to the site to judge a choice', async () => {
    const { client, requests } = await connect();
    await call(client, 'update_design', { font: 'A Font Added Yesterday' });

    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio', body: { font: 'A Font Added Yesterday' } },
    ]);
  });

  it('relays a validation error in the words of the site, which names no setting', async () => {
    const { client } = await connect(() => invalid('select', 'Choose one of the options.'));
    const { isError, text } = await call(client, 'update_design', { layout: 'Sideways' });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (select): Choose one of the options. ${FIELD_NOT_NAMED}`,
    );
  });

  it.each([
    ['box_width', 399],
    ['box_width', 1801],
    ['page_zoom', 49],
    ['border_width', 6],
    ['box_spacing', 24],
    ['avatar_radius', 51],
    ['border_animation_speed', 300],
  ])(
    'refuses %s %d, outside the range of the dashboard, before any request',
    async (field, value) => {
      const { client, requests } = await connect();
      const { isError, text } = await call(client, 'update_design', { [field]: value });

      expect(isError).toBe(true);
      expect(text).toContain(field);
      expect(requests).toEqual([]);
    },
  );

  it('takes the border animation speed in seconds', async () => {
    const { client, requests } = await connect();
    await call(client, 'update_design', { border_animation_speed: 6, border_width: 0 });

    expect(requests[0]?.body).toEqual({ border_animation_speed: '6', border_width: '0' });
  });

  it('names the range of each number setting', async () => {
    const { client } = await connect();
    const settings = await describedArguments(client, 'update_design');

    expect(settings.box_width?.description).toContain('From 400 to 1800 pixels.');
    expect(settings.border_animation_speed?.description).toContain('From 1 to 10 seconds.');
    expect(settings.page_zoom?.description).toContain('From 50 to 200 percent.');
  });

  it('takes the settings of the design section of get_bio', async () => {
    const { client } = await connect();
    const settings = await describedArguments(client, 'update_design');

    expect(Object.keys(settings)).toEqual(sectionFields('design'));
  });
});

describe('update_effects', () => {
  it('sends numbers as strings and everything else as given', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'update_effects', {
      username_glow: true,
      page_enter_animation_speed: 400,
      reveal_screen_blur: 0,
      reveal_screen_text: '[b]Knock first[/b]',
    });

    expect(text).toBe(
      'Updated username_glow, page_enter_animation_speed, reveal_screen_blur, reveal_screen_text.',
    );
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/bio',
        body: {
          username_glow: true,
          page_enter_animation_speed: '400',
          reveal_screen_blur: '0',
          reveal_screen_text: '[b]Knock first[/b]',
        },
      },
    ]);
  });

  it.each([
    ['username_animation_speed', 99],
    ['page_enter_animation_speed', 501],
    ['reveal_screen_blur', 101],
  ])('refuses %s %d before any request', async (field, value) => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'update_effects', { [field]: value });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('takes the settings of the effects section of get_bio', async () => {
    const { client } = await connect();
    const settings = await describedArguments(client, 'update_effects');

    expect(Object.keys(settings)).toEqual(sectionFields('effects'));
  });
});

describe('update_music_player', () => {
  it('sends only the given settings', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'update_music_player', { track_playback_mode: 'Normal' });

    expect(text).toBe('Updated track_playback_mode.');
    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio', body: { track_playback_mode: 'Normal' } },
    ]);
  });
});

describe('update_metadata', () => {
  const both = { page_title: 'moth at night', embed_title: 'Moth', embed_color: '#101014' };

  it('saves the tab title fields with the bio settings', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'update_metadata', {
      page_title: 'moth at night',
      page_title_animation_speed: 400,
    });

    expect(text).toBe('Updated page_title, page_title_animation_speed.');
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/bio',
        body: { page_title: 'moth at night', page_title_animation_speed: '400' },
      },
    ]);
  });

  it('sends the whole embed when one of its fields changes', async () => {
    const { client, requests } = await connect(withBio(sampleBio));
    const { isError, text } = await call(client, 'update_metadata', { embed_title: 'Moth, awake' });

    expect(isError).toBe(false);
    expect(text).toBe('Updated embed_title.');
    expect(requests).toEqual([
      { method: 'GET', path: '/bio/customization' },
      {
        method: 'PATCH',
        path: '/api/bio/metadata/embed',
        body: {
          site_name: 'moth',
          title: 'Moth, awake',
          description: '',
          color: '#a8cbe6',
          image_size: 'Small',
        },
      },
    ]);
  });

  it('saves the embed fields under the names the site uses', async () => {
    const { client, requests } = await connect(withBio(sampleBio));
    const { text } = await call(client, 'update_metadata', {
      embed_site_name: 'moth',
      embed_title: 'Moth',
      embed_description: 'Lamps welcome',
      embed_color: '#101014',
      embed_image_size: 'Big',
    });

    expect(text).toBe(
      'Updated embed_site_name, embed_title, embed_description, embed_color, embed_image_size.',
    );
    expect(requests.slice(1)).toEqual([
      {
        method: 'PATCH',
        path: '/api/bio/metadata/embed',
        body: {
          site_name: 'moth',
          title: 'Moth',
          description: 'Lamps welcome',
          color: '#101014',
          image_size: 'Big',
        },
      },
    ]);
  });

  it('reads the embed first, then sends one request per group when both are given', async () => {
    const { client, requests } = await connect(withBio(sampleBio));
    const { isError, text } = await call(client, 'update_metadata', both);

    expect(isError).toBe(false);
    expect(text).toBe('Updated page_title, embed_title, embed_color.');
    expect(requests).toEqual([
      { method: 'GET', path: '/bio/customization' },
      { method: 'PATCH', path: '/api/bio', body: { page_title: 'moth at night' } },
      {
        method: 'PATCH',
        path: '/api/bio/metadata/embed',
        body: {
          site_name: 'moth',
          title: 'Moth',
          description: '',
          color: '#101014',
          image_size: 'Small',
        },
      },
    ]);
  });

  it('writes nothing when the embed cannot be read', async () => {
    const { client, requests } = await connect(() => new Response('oops', { status: 500 }));
    const { isError } = await call(client, 'update_metadata', both);

    expect(isError).toBe(true);
    expect(requests).toEqual([{ method: 'GET', path: '/bio/customization' }]);
  });

  it('says that the tab title was saved when the embed fields fail after it', async () => {
    const { client, requests } = await connect(
      withBio(sampleBio, () => (requests.length === 2 ? done() : invalid())),
    );
    const { isError, text } = await call(client, 'update_metadata', both);

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED} ` +
        'This error concerns the embed fields only. Already saved: page_title.',
    );
    expect(requests).toHaveLength(3);
  });

  it('reports a failure of the embed fields alone as it is', async () => {
    const { client } = await connect(withBio(sampleBio, () => invalid()));
    const { isError, text } = await call(client, 'update_metadata', { embed_color: 'teal' });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
  });

  it('does not send the embed fields when the tab title fields fail', async () => {
    const { client, requests } = await connect(withBio(sampleBio, () => invalid()));
    const { isError, text } = await call(client, 'update_metadata', both);

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
    expect(requests).toEqual([
      { method: 'GET', path: '/bio/customization' },
      { method: 'PATCH', path: '/api/bio', body: { page_title: 'moth at night' } },
    ]);
  });
});

describe.each(UPDATE_TOOLS)('%s', (name) => {
  it('rejects a call without settings before any request', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, name);

    expect(isError).toBe(true);
    expect(text).toBe('Nothing to change. Pass at least one setting.');
    expect(requests).toEqual([]);
  });

  it('names the get_options list of every setting that has one', async () => {
    const { client } = await connect();
    const settings = await describedArguments(client, name);
    const choices = Object.keys(settings).filter((setting) => setting in OPTIONS_SNAPSHOT);

    expect(choices).not.toEqual([]);
    for (const setting of choices) {
      expect(settings[setting]?.description).toContain(
        `One of the \`${setting}\` values from \`get_options\``,
      );
    }
  });
});

describe('choice descriptions', () => {
  it('give a short list inline and leave a long one to get_options', async () => {
    const { client } = await connect();
    const { border_style, font } = await describedArguments(client, 'update_design');

    expect(border_style?.description).toBe(
      'Line style of the box border. One of the `border_style` values from `get_options` ' +
        '(Dashed, Dotted, Double, Solid).',
    );
    expect(font?.description).toBe(
      'Font of the page. One of the `font` values from `get_options`.',
    );
  });

  it('point to get_options for a list that depends on the account', async () => {
    const { client } = await connect();
    const { avatar_decoration } = await describedArguments(client, 'update_design');

    expect(avatar_decoration?.description).toMatch(
      /One of the `avatar_decoration` values from `get_options`\.$/,
    );
  });
});
