import { describe, expect, it } from 'vitest';
import { envelope, tempFiles } from './fixtures.js';
import { call, connect, done, FIELD_NOT_NAMED, invalid } from './harness.js';

const at = tempFiles(['face.png', 'loop.mp4', 'track.mp3', 'type.woff2', 'arrow.cur', 'diary.txt']);

const TARGETS = [
  ['avatar', '/api/bio/customization/avatar', 'loop.mp4', 'video/mp4'],
  ['banner', '/api/bio/customization/banner', 'face.png', 'image/png'],
  ['background', '/api/bio/customization/background', 'loop.mp4', 'video/mp4'],
  ['favicon', '/api/bio/metadata/favicon', 'face.png', 'image/png'],
  ['embed_image', '/api/bio/metadata/embed/image', 'face.png', 'image/png'],
  ['font', '/api/bio/customization/font', 'type.woff2', 'font/woff2'],
  ['cursor', '/api/bio/customization/cursor', 'arrow.cur', 'image/x-icon'],
];

describe('upload_asset', () => {
  it.each(TARGETS)(
    'posts the %s to %s as the only part, file',
    async (target, path, name, type) => {
      const { client, requests } = await connect();
      const { isError } = await call(client, 'upload_asset', { target, source: at(name) });

      expect(isError).toBe(false);
      expect(requests).toEqual([
        { method: 'POST', path, body: { file: { name, type, text: `bytes of ${name}` } } },
      ]);
    },
  );

  it('returns the new URL when the site reports it', async () => {
    const { client } = await connect(() => done({ url: 'https://cdn.example/avatars/4182.png' }));
    const { text } = await call(client, 'upload_asset', {
      target: 'avatar',
      source: at('face.png'),
    });

    expect(JSON.parse(text)).toEqual({ url: 'https://cdn.example/avatars/4182.png' });
  });

  it('points to get_bio when the site reports no URL', async () => {
    const { client } = await connect();
    const { text } = await call(client, 'upload_asset', {
      target: 'avatar',
      source: at('face.png'),
    });

    expect(text).toBe('Uploaded. The assets section of `get_bio` has the new URL.');
  });

  it('points to the metadata section for the link preview image', async () => {
    const { client } = await connect();
    const { text } = await call(client, 'upload_asset', {
      target: 'embed_image',
      source: at('face.png'),
    });

    expect(text).toBe('Uploaded. The metadata section of `get_bio` has the new URL.');
  });

  it.each([
    ['avatar', 'track.mp3'],
    ['favicon', 'loop.mp4'],
    ['embed_image', 'loop.mp4'],
    ['font', 'face.png'],
    ['cursor', 'loop.mp4'],
    ['avatar', 'diary.txt'],
  ])('refuses to fill %s with %s and sends nothing', async (target, name) => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'upload_asset', { target, source: at(name) });

    expect(isError).toBe(true);
    expect(text).toContain(`"${name}" was refused`);
    expect(requests).toEqual([]);
  });

  it('refuses a target it does not know', async () => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'upload_asset', {
      target: '../profile',
      source: at('face.png'),
    });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('relays a validation error in the words of the site, which names no field', async () => {
    const { client } = await connect(() => invalid());
    const { isError, text } = await call(client, 'upload_asset', {
      target: 'avatar',
      source: at('face.png'),
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
  });

  it('relays the refusal of a file the site finds too large', async () => {
    const { client } = await connect(() =>
      envelope(413, 'contentTooLarge', 'The file is too large.'),
    );
    const { isError, text } = await call(client, 'upload_asset', {
      target: 'banner',
      source: at('face.png'),
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (contentTooLarge): The file is too large.',
    );
  });
});

describe('remove_asset', () => {
  it.each(TARGETS)('deletes the %s at %s', async (target, path) => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'remove_asset', { target });

    expect(text).toBe(`Removed the ${target}.`);
    expect(requests).toEqual([{ method: 'DELETE', path }]);
  });
});

describe('link icons', () => {
  it('uploads an image as the icon of a link', async () => {
    const { client, requests } = await connect(() =>
      done({ url: 'https://cdn.example/icons/11.png' }),
    );
    const { text } = await call(client, 'upload_link_icon', {
      link_id: 11,
      source: at('face.png'),
    });

    expect(JSON.parse(text)).toEqual({ url: 'https://cdn.example/icons/11.png' });
    expect(requests).toEqual([
      {
        method: 'POST',
        path: '/api/bio/links/11/icon',
        body: { file: { name: 'face.png', type: 'image/png', text: 'bytes of face.png' } },
      },
    ]);
  });

  it('takes images only', async () => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'upload_link_icon', {
      link_id: 11,
      source: at('loop.mp4'),
    });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('removes the icon of a link', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'remove_link_icon', { link_id: 11 });

    expect(text).toBe('Removed the custom icon of link 11.');
    expect(requests).toEqual([{ method: 'DELETE', path: '/api/bio/links/11/icon' }]);
  });
});

describe('song files', () => {
  it.each([
    ['audio', 'track.mp3', 'audio/mpeg'],
    ['cover', 'face.png', 'image/png'],
    ['background', 'loop.mp4', 'video/mp4'],
  ])('uploads the %s of a song', async (part, name, type) => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'upload_song_file', {
      song_id: 31,
      part,
      source: at(name),
    });

    expect(text).toBe('Uploaded. The songs section of `get_bio` has the new URL.');
    expect(requests).toEqual([
      {
        method: 'POST',
        path: `/api/bio/music/31/${part}`,
        body: { file: { name, type, text: `bytes of ${name}` } },
      },
    ]);
  });

  it.each([
    ['audio', 'face.png'],
    ['cover', 'loop.mp4'],
    ['background', 'track.mp3'],
  ])('refuses to replace the %s with %s', async (part, name) => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'upload_song_file', {
      song_id: 31,
      part,
      source: at(name),
    });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it.each(['cover', 'background'])('removes the %s of a song', async (part) => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'remove_song_file', { song_id: 31, part });

    expect(text).toBe(`Removed the ${part} of song 31.`);
    expect(requests).toEqual([{ method: 'DELETE', path: `/api/bio/music/31/${part}` }]);
  });

  it('does not offer to remove the audio', async () => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'remove_song_file', { song_id: 31, part: 'audio' });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });
});

describe('ids', () => {
  it.each([
    ['upload_link_icon', 'link_id', {}],
    ['remove_link_icon', 'link_id', {}],
    ['upload_song_file', 'song_id', { part: 'cover' }],
    ['remove_song_file', 'song_id', { part: 'cover' }],
  ])('%s refuses a %s that would change the route', async (name, argument, args) => {
    const { client, requests } = await connect();

    for (const id of ['..', '../../imagehost/gallery', '11/icon', '11?x=1', '']) {
      const result = await call(client, name, { ...args, source: at('face.png'), [argument]: id });
      expect(result.isError).toBe(true);
    }
    expect(requests).toEqual([]);
  });
});

describe('over HTTP', () => {
  it('refuses a local path and asks for a URL', async () => {
    const { client, requests } = await connect(() => done(), false);
    const { isError, text } = await call(client, 'upload_asset', {
      target: 'avatar',
      source: at('face.png'),
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      'This server cannot read files from a local path. Put the file online and pass its http(s) URL instead.',
    );
    expect(requests).toEqual([]);
  });

  it('describes the source argument as a URL only', async () => {
    const describedAs = async (allowLocalFiles: boolean) => {
      const { client } = await connect(() => done(), allowLocalFiles);
      const { tools } = await client.listTools();
      const upload = tools.find((candidate) => candidate.name === 'upload_link_icon');
      return JSON.stringify(upload?.inputSchema.properties?.source);
    };

    expect(await describedAs(false)).toContain('Local file paths are not accepted.');
    expect(await describedAs(true)).toContain('absolute path of a file on this computer');
  });
});
