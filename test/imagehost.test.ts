import { describe, expect, it } from 'vitest';
import { flightResponse, sampleBio, tempFiles } from './fixtures.js';
import { call, connect, done, FIELD_NOT_NAMED, invalid } from './harness.js';

const WEBHOOK = 'https://discord.example/api/webhooks/100000000000000001/t0k3n-of-the-channel';

const config = {
  sub_domain: 'moth',
  domain: 'i.fakecrime.bio',
  directory: 'shots',
  site_name: 'porch light',
  site_name_url: null,
  author: 'Moth',
  author_url: null,
  title: 'Screenshot',
  description: null,
  discord_webhook: WEBHOOK,
  embed_color: '#a8cbe6',
  random_embed_color: false,
  file_name_length: '8',
  anonymous: false,
  timestamp: true,
  embed: true,
  file_name_extension: true,
  file_name_emoji: false,
  upload_secret: 'fc_5ecr3t-upload-key',
};

const at = tempFiles(['shot.png', 'diary.txt']);

describe('get_imagehost_config', () => {
  it('reads the settings from the configuration page', async () => {
    const { client, requests } = await connect(() => flightResponse({ defaults: config }));
    const { isError, text } = await call(client, 'get_imagehost_config');

    expect(isError).toBe(false);
    expect(requests).toEqual([{ method: 'GET', path: '/imagehost/configuration' }]);
    expect(JSON.parse(text)).toMatchObject({
      sub_domain: 'moth',
      domain: 'i.fakecrime.bio',
      file_name_length: '8',
      site_name_url: null,
      timestamp: true,
    });
  });

  it('reports the webhook as a flag and never as a URL', async () => {
    const { client } = await connect(() => flightResponse({ defaults: config }));
    const { text } = await call(client, 'get_imagehost_config');

    expect(JSON.parse(text)).toMatchObject({ discord_webhook_set: true });
    expect(JSON.parse(text)).not.toHaveProperty('discord_webhook');
    expect(text).not.toContain('webhooks/');
    expect(text).not.toContain('t0k3n');
  });

  it.each([null, '', undefined])('reports a webhook of %o as not set', async (discord_webhook) => {
    const { client } = await connect(() =>
      flightResponse({ defaults: { ...config, discord_webhook } }),
    );
    const { text } = await call(client, 'get_imagehost_config');

    expect(JSON.parse(text)).toMatchObject({ discord_webhook_set: false });
  });

  it('returns nothing but the settings and the flag', async () => {
    const { client } = await connect(() => flightResponse({ defaults: config }));
    const { text } = await call(client, 'get_imagehost_config');
    const { discord_webhook, upload_secret, ...settings } = config;

    expect(JSON.parse(text)).toEqual({ ...settings, discord_webhook_set: true });
    expect(text).not.toContain(upload_secret);
    expect(text).not.toContain(discord_webhook);
  });

  it('says so when the page does not carry the settings', async () => {
    const { client } = await connect(() => flightResponse({ defaults: sampleBio }));
    const { isError, text } = await call(client, 'get_imagehost_config');

    expect(isError).toBe(true);
    expect(text).toContain('The page /imagehost/configuration does not carry the "defaults"');
  });
});

describe('update_imagehost_config', () => {
  it('sends only the given fields, with numbers as text and switches as booleans', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'update_imagehost_config', {
      domain: 'fakecri.me',
      file_name_length: 12,
      random_embed_color: true,
      embed_color: '#ffcc00',
      file_name_emoji: false,
    });

    expect(isError).toBe(false);
    expect(text).toBe(
      'Updated domain, file_name_length, file_name_emoji, embed_color, random_embed_color.',
    );
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/imagehost/configuration',
        body: {
          domain: 'fakecri.me',
          file_name_length: '12',
          random_embed_color: true,
          embed_color: '#ffcc00',
          file_name_emoji: false,
        },
      },
    ]);
  });

  it('sets the webhook without repeating it in the result', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'update_imagehost_config', { discord_webhook: WEBHOOK });

    expect(text).toBe('Updated discord_webhook.');
    expect(requests[0]?.body).toEqual({ discord_webhook: WEBHOOK });
  });

  it('clears the webhook with null', async () => {
    const { client, requests } = await connect();
    await call(client, 'update_imagehost_config', { discord_webhook: null });

    expect(requests[0]?.body).toEqual({ discord_webhook: null });
  });

  it('leaves the judgement of the domain to the site', async () => {
    const { client, requests } = await connect(() =>
      invalid('select', 'Choose one of the options.'),
    );
    const { isError, text } = await call(client, 'update_imagehost_config', {
      domain: 'moth.example',
    });

    expect(requests).toHaveLength(1);
    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (select): Choose one of the options. ${FIELD_NOT_NAMED}`,
    );
  });

  it('rejects a call without fields before any request', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'update_imagehost_config');

    expect(isError).toBe(true);
    expect(text).toBe('Nothing to change. Pass at least one field.');
    expect(requests).toEqual([]);
  });
});

describe('upload_to_imagehost', () => {
  it('posts the file as the part file and returns the link', async () => {
    const { client, requests } = await connect(() =>
      done({ url: 'https://moth.i.fakecrime.bio/shots/a1b2c3d4.png' }),
    );
    const { isError, text } = await call(client, 'upload_to_imagehost', { source: at('shot.png') });

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual({ url: 'https://moth.i.fakecrime.bio/shots/a1b2c3d4.png' });
    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/api/imagehost/upload',
        body: { file: { name: 'shot.png', type: 'image/png', text: 'bytes of shot.png' } },
      },
    ]);
  });

  it('says so when the site reports no link', async () => {
    const { client } = await connect();
    const { isError, text } = await call(client, 'upload_to_imagehost', { source: at('shot.png') });

    expect(isError).toBe(false);
    expect(text).toBe(
      'Uploaded, but the site did not report the link. `list_imagehost_uploads` has it.',
    );
  });

  it('refuses a file that is neither image nor video and sends nothing', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'upload_to_imagehost', {
      source: at('diary.txt'),
    });

    expect(isError).toBe(true);
    expect(text).toContain('"diary.txt" was refused');
    expect(requests).toEqual([]);
  });

  it('relays a validation error in the words of the site, which names no field', async () => {
    const { client } = await connect(() => invalid());
    const { isError, text } = await call(client, 'upload_to_imagehost', { source: at('shot.png') });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
  });
});

describe('list_imagehost_uploads', () => {
  const uploads = [
    {
      id: 9012,
      name: 'porch-at-night.png',
      url: 'https://moth.i.fakecrime.bio/shots/a1b2c3d4.png',
      preview: 'https://cdn.example/previews/9012.webp',
      mime_type: 'image/png',
      size: 482113,
      created_at: '$D2026-10-30T00:02:04.000Z',
      delete_token: 'd3l3t3-m3',
    },
    {
      id: 9004,
      name: 'lamp.mp4',
      url: 'https://moth.i.fakecrime.bio/shots/e5f6a7b8.mp4',
      preview: null,
      mime_type: 'video/mp4',
      size: 7340032,
      created_at: '$D2026-09-12T19:40:00.000Z',
    },
  ];

  it('reads the uploads from the gallery page, in its order, with dates as ISO text', async () => {
    const { client, requests } = await connect(() => flightResponse({ uploads }));
    const { isError, text } = await call(client, 'list_imagehost_uploads');

    expect(isError).toBe(false);
    expect(requests).toEqual([{ method: 'GET', path: '/imagehost/gallery' }]);
    expect(JSON.parse(text)).toEqual([
      {
        id: 9012,
        name: 'porch-at-night.png',
        url: 'https://moth.i.fakecrime.bio/shots/a1b2c3d4.png',
        preview: 'https://cdn.example/previews/9012.webp',
        mime_type: 'image/png',
        size: 482113,
        created_at: '2026-10-30T00:02:04.000Z',
      },
      {
        id: 9004,
        name: 'lamp.mp4',
        url: 'https://moth.i.fakecrime.bio/shots/e5f6a7b8.mp4',
        preview: null,
        mime_type: 'video/mp4',
        size: 7340032,
        created_at: '2026-09-12T19:40:00.000Z',
      },
    ]);
  });

  it('passes on nothing but the fields it lists', async () => {
    const { client } = await connect(() => flightResponse({ uploads }));
    const { text } = await call(client, 'list_imagehost_uploads');

    expect(text).not.toContain('d3l3t3-m3');
  });

  it('returns an empty list for an empty gallery', async () => {
    const { client } = await connect(() => flightResponse({ uploads: [] }));
    const { isError, text } = await call(client, 'list_imagehost_uploads');

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual([]);
  });

  it('says so when the page does not carry the uploads', async () => {
    const { client } = await connect(() => flightResponse({ defaults: config }));
    const { isError, text } = await call(client, 'list_imagehost_uploads');

    expect(isError).toBe(true);
    expect(text).toContain('The page /imagehost/gallery does not carry the "uploads"');
  });
});

describe('delete_imagehost_upload', () => {
  it('deletes the one upload with the id', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'delete_imagehost_upload', { id: 9012 });

    expect(isError).toBe(false);
    expect(text).toBe('Deleted upload 9012.');
    expect(requests).toEqual([{ method: 'DELETE', path: '/api/imagehost/gallery/9012' }]);
  });

  it.each([undefined, '', '.', '..', '9012/', '9012/..', '../gallery', '9012?all=1', ' '])(
    'refuses the id %o, which could reach the route that deletes every upload',
    async (id) => {
      const { client, requests } = await connect();

      expect((await call(client, 'delete_imagehost_upload', { id })).isError).toBe(true);
      expect(requests).toEqual([]);
    },
  );
});

describe('tool listing', () => {
  it('offers exactly five image host tools', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const names = tools.map((listed) => listed.name).filter((name) => name.includes('imagehost'));

    expect(names).toEqual([
      'get_imagehost_config',
      'update_imagehost_config',
      'upload_to_imagehost',
      'list_imagehost_uploads',
      'delete_imagehost_upload',
    ]);
  });
});
