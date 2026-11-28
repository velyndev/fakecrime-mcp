import { describe, expect, it } from 'vitest';
import type { Bio, BioLink, BioSong } from '../src/fakecrime/types.js';
import { completeOrder } from '../src/tools/lists.js';
import { envelope, flightResponse, sampleBio, tempFiles } from './fixtures.js';
import {
  call,
  changingBio,
  connect,
  FIELD_NOT_NAMED,
  invalid,
  withBio,
  type SentRequest,
} from './harness.js';

const link = (id: number): BioLink => ({
  id,
  icon: 'Website',
  custom_icon: null,
  color: null,
  title: null,
  description: null,
  url: `https://porch.example/${id}`,
  copyable_text: null,
  style: 'Icon',
  type: 'URL',
  hidden_at: null,
});

const song = (id: number): BioSong => ({
  id,
  name: `Track ${id}`,
  url: null,
  cover: null,
  background: null,
  audio: `https://cdn.example/audio/${id}.mp3`,
  hidden_at: null,
});

const crowdedBio: Bio = {
  ...sampleBio,
  links: [11, 12, 13, 14].map(link),
  songs: [31, 32, 33].map(song),
};

const READ = { method: 'GET', path: '/bio/customization' };
const NOT_TOLD = (list: string) =>
  'Added, but the new item could not be told apart from the others, so its id is not known. ' +
  `The ${list} section of \`get_bio\` lists the items with their ids.`;

/** The bio as it is before an add, and with `items` in `list` once something was written. */
const adding = (list: 'links' | 'showcases' | 'tags' | 'songs', items: unknown[]) =>
  changingBio(crowdedBio, { ...crowdedBio, [list]: items });

const at = tempFiles(['icon.png', 'track.mp3', 'cover.jpg', 'loop.mp4']);

describe('add_link', () => {
  const added = () => adding('links', [link(15), ...crowdedBio.links]);
  const empty = { title: '', description: '', color: '', url: '', copyable_text: '', email: '' };

  it.each([
    ['URL', 'https://github.example/moth', { url: 'https://github.example/moth' }],
    ['Copyable Text', 'moth#0001', { copyable_text: 'moth#0001' }],
    ['Email', 'moth@porch.example', { email: 'moth@porch.example' }],
  ])(
    'sends every field of a %s link, with the value in the field of its type',
    async (type, value, field) => {
      const { client, requests } = await connect(added());
      const { isError, text } = await call(client, 'add_link', { type, value, icon: 'GitHub' });

      expect(isError).toBe(false);
      expect(JSON.parse(text)).toEqual({ id: 15 });
      expect(requests).toEqual([
        READ,
        {
          method: 'POST',
          path: '/api/bio/links',
          body: { ...empty, icon: 'GitHub', style: 'Icon', type, ...field },
        },
        READ,
      ]);
    },
  );

  it('adds a URL link with the Website icon in the Icon style unless told otherwise', async () => {
    const { client, requests } = await connect(added());
    await call(client, 'add_link', { value: 'https://porch.example' });

    expect(requests[1]?.body).toMatchObject({
      icon: 'Website',
      style: 'Icon',
      type: 'URL',
      url: 'https://porch.example',
    });
  });

  it('sends the other fields as text parts and the custom icon as a file part', async () => {
    const { client, requests } = await connect(added());
    await call(client, 'add_link', {
      value: 'https://porch.example',
      title: 'Porch',
      description: 'Lights on',
      color: '#a8cbe6',
      style: 'Card',
      custom_icon_source: at('icon.png'),
    });

    expect(requests[1]?.body).toEqual({
      icon: 'Website',
      style: 'Card',
      title: 'Porch',
      description: 'Lights on',
      color: '#a8cbe6',
      type: 'URL',
      url: 'https://porch.example',
      copyable_text: '',
      email: '',
      custom_icon: { name: 'icon.png', type: 'image/png', text: 'bytes of icon.png' },
    });
  });

  it('finds the new id wherever the site puts the new item', async () => {
    const { client } = await connect(adding('links', [...crowdedBio.links, link(15)]));
    const { text } = await call(client, 'add_link', { value: 'https://porch.example' });

    expect(JSON.parse(text)).toEqual({ id: 15 });
  });

  it.each([
    ['no id is new', crowdedBio.links],
    ['two ids are new', [...crowdedBio.links, link(15), link(16)]],
  ])('says that the id is not known when %s, and does not guess', async (_name, links) => {
    const { client } = await connect(adding('links', links));
    const { isError, text } = await call(client, 'add_link', { value: 'https://porch.example' });

    expect(isError).toBe(false);
    expect(text).toBe(NOT_TOLD('links'));
  });

  it('reports the link as added when the list cannot be read afterwards', async () => {
    let written = false;
    const { client, requests } = await connect(({ method }: SentRequest) => {
      if (method !== 'GET') written = true;
      else if (written) return new Response('oops', { status: 502 });
      return method === 'GET' ? flightResponse({ defaults: crowdedBio }) : envelope(200, 'ok', '');
    });
    const { isError, text } = await call(client, 'add_link', { value: 'https://porch.example' });

    expect(isError).toBe(false);
    expect(text).toBe(NOT_TOLD('links'));
    expect(requests.map((request) => request.method)).toEqual(['GET', 'POST', 'GET']);
  });

  it('adds nothing when the list cannot be read first', async () => {
    const { client, requests } = await connect(() => new Response('oops', { status: 502 }));
    const { isError } = await call(client, 'add_link', { value: 'https://porch.example' });

    expect(isError).toBe(true);
    expect(requests).toEqual([READ]);
  });

  it('refuses a type whose value field it does not know', async () => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'add_link', { type: 'Phone', value: '555 0100' });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('sends nothing when the icon file is refused', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'add_link', {
      value: 'https://porch.example',
      custom_icon_source: at('track.mp3'),
    });

    expect(isError).toBe(true);
    expect(text).toContain('"track.mp3" was refused');
    expect(requests).toEqual([]);
  });

  it('relays a validation error in the words of the site, which names no field', async () => {
    const { client } = await connect(
      withBio(crowdedBio, () => invalid('select', 'Choose one of the options.')),
    );
    const { isError, text } = await call(client, 'add_link', { value: 'porch', style: 'Round' });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (select): Choose one of the options. ${FIELD_NOT_NAMED}`,
    );
  });

  it('relays the refusal of a full list', async () => {
    const { client } = await connect(
      withBio(crowdedBio, () =>
        envelope(403, 'limitReached', 'You have reached the link limit of your plan.'),
      ),
    );
    const { isError, text } = await call(client, 'add_link', { value: 'https://porch.example' });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (limitReached): You have reached the link limit of ' +
        'your plan.',
    );
  });
});

describe('update_link', () => {
  const whole = {
    icon: 'Website',
    style: 'Icon',
    title: '',
    description: '',
    color: '',
    type: 'URL',
    url: 'https://porch.example/11',
    copyable_text: '',
    email: '',
  };

  it('sends the whole link when one field changes, with unset text as empty text', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { isError, text } = await call(client, 'update_link', { id: 11, title: 'Source' });

    expect(isError).toBe(false);
    expect(text).toBe('Updated title of item 11 in links.');
    expect(requests).toEqual([
      READ,
      { method: 'PATCH', path: '/api/bio/links/11', body: { ...whole, title: 'Source' } },
    ]);
  });

  it('keeps what the link has in the fields that are not given', async () => {
    const tagged = { ...link(11), title: 'Code', description: 'All of it', color: '#5865f2' };
    const { client, requests } = await connect(
      withBio({ ...crowdedBio, links: [tagged, link(12)] }),
    );
    await call(client, 'update_link', { id: '11', style: 'Box', description: '' });

    expect(requests[1]?.body).toEqual({
      ...whole,
      style: 'Box',
      title: 'Code',
      description: '',
      color: '#5865f2',
    });
  });

  it('sends a new value in the field of the type given with it and empties the others', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { text } = await call(client, 'update_link', {
      id: 11,
      type: 'Email',
      value: 'moth@porch.example',
    });

    expect(text).toBe('Updated type, email of item 11 in links.');
    expect(requests[1]?.body).toEqual({
      ...whole,
      type: 'Email',
      url: '',
      email: 'moth@porch.example',
    });
  });

  describe('of an Email link, which the site stores with its address in url', () => {
    const mail: BioLink = { ...link(12), icon: 'Email', type: 'Email', url: 'moth@porch.example' };
    const stored = withBio({ ...crowdedBio, links: [link(11), mail] });
    const sent = { ...whole, icon: 'Email', type: 'Email', url: '', email: 'moth@porch.example' };

    it('sends the address in email and leaves url empty when only the title changes', async () => {
      const { client, requests } = await connect(stored);
      const { isError, text } = await call(client, 'update_link', { id: 12, title: 'Write me' });

      expect(isError).toBe(false);
      expect(text).toBe('Updated title of item 12 in links.');
      expect(requests[1]).toEqual({
        method: 'PATCH',
        path: '/api/bio/links/12',
        body: { ...sent, title: 'Write me' },
      });
    });

    it('sends a new address in email', async () => {
      const { client, requests } = await connect(stored);
      await call(client, 'update_link', { id: 12, type: 'Email', value: 'lamp@porch.example' });

      expect(requests[1]?.body).toEqual({ ...sent, email: 'lamp@porch.example' });
    });

    it.each([
      ['URL', { url: 'https://porch.example/mail' }],
      ['Copyable Text', { copyable_text: 'moth@porch.example' }],
    ])('leaves email empty when the link becomes a %s link', async (type, field) => {
      const { client, requests } = await connect(stored);
      await call(client, 'update_link', { id: 12, type, value: Object.values(field)[0] });

      expect(requests[1]?.body).toEqual({ ...sent, type, url: '', email: '', ...field });
    });

    it('does not move the address of a link of another type', async () => {
      const { client, requests } = await connect(stored);
      await call(client, 'update_link', { id: 11, title: 'Source' });

      expect(requests[1]?.body).toMatchObject({ url: 'https://porch.example/11', email: '' });
    });
  });

  it.each([{ type: 'Copyable Text' }, { value: 'moth#0002' }])(
    'refuses %o without its counterpart',
    async (half) => {
      const { client, requests } = await connect(withBio(crowdedBio));
      const { isError, text } = await call(client, 'update_link', { id: 12, ...half });

      expect(isError).toBe(true);
      expect(text).toContain('`type` and `value` belong together');
      expect(requests).toEqual([]);
    },
  );

  it('rejects a call without fields before any request', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { isError, text } = await call(client, 'update_link', { id: 11 });

    expect(isError).toBe(true);
    expect(text).toBe('Nothing to change. Pass at least one field besides `id`.');
    expect(requests).toEqual([]);
  });

  it('relays a validation error in the words of the site, which names no field', async () => {
    const { client } = await connect(withBio(crowdedBio, () => invalid()));
    const { isError, text } = await call(client, 'update_link', { id: 11, title: 'Source' });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
  });
});

describe('showcases', () => {
  const second = {
    id: 22,
    title: 'Find me',
    type: 'Discord Presence',
    content: '1000',
    hidden_at: null,
  };

  it('adds a showcase whole and returns the id of the one that is new, here at the front', async () => {
    const { client, requests } = await connect(
      adding('showcases', [second, ...crowdedBio.showcases]),
    );
    const { text } = await call(client, 'add_showcase', {
      type: 'Discord Presence',
      content: '100000000000000002',
      title: 'Find me',
    });

    expect(JSON.parse(text)).toEqual({ id: 22 });
    expect(requests).toEqual([
      READ,
      {
        method: 'POST',
        path: '/api/bio/showcases',
        body: { type: 'Discord Presence', content: '100000000000000002', title: 'Find me' },
      },
      READ,
    ]);
  });

  it('adds a showcase without a title with an empty one', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    await call(client, 'add_showcase', { type: 'YouTube', content: 'https://video.example/v/1' });

    expect(requests[1]?.body).toEqual({
      type: 'YouTube',
      content: 'https://video.example/v/1',
      title: '',
    });
  });

  it('leaves the judgement of the type to the site', async () => {
    const { client, requests } = await connect(
      withBio(crowdedBio, () => invalid('select', 'Choose one of the options.')),
    );
    const { isError, text } = await call(client, 'add_showcase', {
      type: 'Bandcamp Album',
      content: 'https://moth.bandcamp.example/album/porch',
    });

    expect(requests).toHaveLength(2);
    expect(isError).toBe(true);
    expect(text).toContain('(select): Choose one of the options.');
  });

  it('sends the whole showcase when only its title changes', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { text } = await call(client, 'update_showcase', { id: 21, title: 'Still on repeat' });

    expect(text).toBe('Updated title of item 21 in showcases.');
    expect(requests).toEqual([
      READ,
      {
        method: 'PATCH',
        path: '/api/bio/showcases/21',
        body: {
          type: 'Spotify Track',
          content: 'https://open.spotify.example/track/abc',
          title: 'Still on repeat',
        },
      },
    ]);
  });

  it('rejects an update without fields before any request', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));

    expect((await call(client, 'update_showcase', { id: 21 })).isError).toBe(true);
    expect(requests).toEqual([]);
  });
});

describe('tags', () => {
  const lamp = { id: 42, tag: 'lamp enjoyer', color: null, hidden_at: null };

  it.each([
    ['the text alone', { tag: 'lamp enjoyer' }],
    ['a color', { tag: 'lamp enjoyer', color: '#ffcc00' }],
    ['the theme color', { tag: 'lamp enjoyer', color: '' }],
  ])('adds a tag with %s and returns its id', async (_name, fields) => {
    const { client, requests } = await connect(adding('tags', [lamp, ...crowdedBio.tags]));
    const { text } = await call(client, 'add_tag', fields);

    expect(JSON.parse(text)).toEqual({ id: 42 });
    expect(requests).toEqual([READ, { method: 'POST', path: '/api/bio/tags', body: fields }, READ]);
  });

  it('sends the whole tag when its text changes', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    await call(client, 'update_tag', { id: 41, tag: 'diurnal' });

    expect(requests).toEqual([
      READ,
      { method: 'PATCH', path: '/api/bio/tags/41', body: { tag: 'diurnal', color: '' } },
    ]);
  });

  it('sends the whole tag when its color changes', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { text } = await call(client, 'update_tag', { id: 41, color: '#ffcc00' });

    expect(text).toBe('Updated color of item 41 in tags.');
    expect(requests[1]?.body).toEqual({ tag: 'nocturnal', color: '#ffcc00' });
  });

  it('takes a tag back to the theme color with an empty color', async () => {
    const colored = { id: 41, tag: 'nocturnal', color: '#ffcc00', hidden_at: null };
    const { client, requests } = await connect(withBio({ ...crowdedBio, tags: [colored] }));
    await call(client, 'update_tag', { id: 41, color: '' });

    expect(requests[1]?.body).toEqual({ tag: 'nocturnal', color: '' });
  });
});

describe('songs', () => {
  const added = () => adding('songs', [song(34), ...crowdedBio.songs]);

  it('adds a song with its files as multipart parts and returns its id', async () => {
    const { client, requests } = await connect(added());
    const { text } = await call(client, 'add_song', {
      name: 'Moonlit',
      url: 'https://music.example/moonlit',
      audio_source: at('track.mp3'),
      cover_source: at('cover.jpg'),
      background_source: at('loop.mp4'),
    });

    expect(JSON.parse(text)).toEqual({ id: 34 });
    expect(requests).toEqual([
      READ,
      {
        method: 'POST',
        path: '/api/bio/music',
        body: {
          name: 'Moonlit',
          url: 'https://music.example/moonlit',
          audio: { name: 'track.mp3', type: 'audio/mpeg', text: 'bytes of track.mp3' },
          cover: { name: 'cover.jpg', type: 'image/jpeg', text: 'bytes of cover.jpg' },
          background: { name: 'loop.mp4', type: 'video/mp4', text: 'bytes of loop.mp4' },
        },
      },
      READ,
    ]);
  });

  it('sends only the name and the audio when nothing else is given', async () => {
    const { client, requests } = await connect(added());
    await call(client, 'add_song', { name: 'Moonlit', audio_source: at('track.mp3') });

    expect(Object.keys(requests[1]?.body ?? {})).toEqual(['name', 'audio']);
  });

  it.each([
    ['audio_source', 'cover.jpg'],
    ['cover_source', 'loop.mp4'],
    ['background_source', 'track.mp3'],
  ])('refuses a file of the wrong kind as %s', async (argument, name) => {
    const { client, requests } = await connect(added());
    const { isError, text } = await call(client, 'add_song', {
      name: 'Moonlit',
      audio_source: at('track.mp3'),
      [argument]: at(name),
    });

    expect(isError).toBe(true);
    expect(text).toContain(`"${name}" was refused`);
    expect(requests).toEqual([]);
  });

  it('requires the audio file', async () => {
    const { client, requests } = await connect(added());

    expect((await call(client, 'add_song', { name: 'Moonlit' })).isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('sends the whole song when its name changes', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    await call(client, 'update_song', { id: 31, name: 'Porch Light (Live)' });

    expect(requests).toEqual([
      READ,
      { method: 'PATCH', path: '/api/bio/music/31', body: { name: 'Porch Light (Live)', url: '' } },
    ]);
  });

  it('keeps the name of a song when its link changes', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    await call(client, 'update_song', { id: 32, url: 'https://music.example/32' });

    expect(requests[1]?.body).toEqual({ name: 'Track 32', url: 'https://music.example/32' });
  });
});

describe('an update of an item that is not there', () => {
  it.each([
    ['update_link', 'links', { title: 'x' }],
    ['update_showcase', 'showcases', { title: 'x' }],
    ['update_tag', 'tags', { tag: 'x' }],
    ['update_song', 'songs', { name: 'x' }],
  ])('%s says so after reading the list, and writes nothing', async (name, list, fields) => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { isError, text } = await call(client, name, { id: 99, ...fields });

    expect(isError).toBe(true);
    expect(text).toBe(
      `There is no item with id 99 in ${list}. The ${list} section of \`get_bio\` lists the ` +
        'current ids.',
    );
    expect(requests).toEqual([READ]);
  });
});

const BASES = [
  ['links', '/api/bio/links'],
  ['showcases', '/api/bio/showcases'],
  ['tags', '/api/bio/tags'],
  ['songs', '/api/bio/music'],
];

describe('remove_item', () => {
  it.each(BASES)('deletes from %s at %s', async (list, base) => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'remove_item', { list, id: 7 });

    expect(text).toBe(`Removed item 7 from ${list}.`);
    expect(requests).toEqual([{ method: 'DELETE', path: `${base}/7` }]);
  });
});

describe('set_item_hidden', () => {
  it.each(BASES)('sets the status of an item in %s', async (list, base) => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'set_item_hidden', { list, id: 7, hidden: true });

    expect(text).toBe(`Item 7 in ${list} is now hidden.`);
    expect(requests).toEqual([
      { method: 'PATCH', path: `${base}/7/status`, body: { hidden: true } },
    ]);
  });

  it('shows an item again', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'set_item_hidden', {
      list: 'links',
      id: 12,
      hidden: false,
    });

    expect(text).toBe('Item 12 in links is now shown.');
    expect(requests[0]?.body).toEqual({ hidden: false });
  });
});

describe('reorder_items', () => {
  it('puts the given ids first and keeps the rest in their current order', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { isError, text } = await call(client, 'reorder_items', { list: 'links', ids: [13, 11] });

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual({ order: [13, 11, 12, 14] });
    expect(requests).toEqual([
      READ,
      { method: 'PATCH', path: '/api/bio/links/order', body: [13, 11, 12, 14] },
    ]);
  });

  it('sends songs to the music route', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    await call(client, 'reorder_items', { list: 'songs', ids: [33] });

    expect(requests[1]).toEqual({
      method: 'PATCH',
      path: '/api/bio/music/order',
      body: [33, 31, 32],
    });
  });

  it('rejects an id that is not in the list without writing', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { isError, text } = await call(client, 'reorder_items', { list: 'links', ids: [13, 99] });

    expect(isError).toBe(true);
    expect(text).toBe(
      'There is no item with id 99 in links. The links section of `get_bio` lists the current ids.',
    );
    expect(requests).toEqual([READ]);
  });

  it('rejects an empty list of ids before any request', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));

    expect((await call(client, 'reorder_items', { list: 'links', ids: [] })).isError).toBe(true);
    expect(requests).toEqual([]);
  });
});

describe('completeOrder', () => {
  const items = [{ id: 1 }, { id: 2 }, { id: 'a3' }, { id: 4 }];

  it('accepts an id as text or number and returns it the way the site gave it', () => {
    expect(completeOrder(items, ['4', 'a3'], 'links')).toEqual([4, 'a3', 1, 2]);
  });

  it('counts an id once when it is given twice', () => {
    expect(completeOrder(items, [2, 2, 1], 'links')).toEqual([2, 1, 'a3', 4]);
  });

  it('returns the full list unchanged in length when every id is given', () => {
    expect(completeOrder(items, [4, 'a3', 2, 1], 'links')).toEqual([4, 'a3', 2, 1]);
  });

  it('names the section in the error for an unknown id', () => {
    expect(() => completeOrder(items, [5], 'badges')).toThrow(
      'There is no item with id 5 in badges.',
    );
  });
});

describe('ids and list names', () => {
  const calls: [string, Record<string, unknown>][] = [
    ['update_link', { title: 'x' }],
    ['update_showcase', { title: 'x' }],
    ['update_tag', { tag: 'x' }],
    ['update_song', { name: 'x' }],
    ['remove_item', { list: 'links' }],
    ['set_item_hidden', { list: 'links', hidden: true }],
  ];

  it.each(calls)('%s refuses an id that would change the route', async (name, args) => {
    const { client, requests } = await connect(withBio(crowdedBio));

    for (const id of ['..', '../profile', '11/status', '11?x=1', '11#', ' 11', '']) {
      expect((await call(client, name, { ...args, id })).isError).toBe(true);
    }
    expect(requests).toEqual([]);
  });

  it('reorder_items refuses an id that would change the route', async () => {
    const { client, requests } = await connect(withBio(crowdedBio));
    const { isError } = await call(client, 'reorder_items', { list: 'links', ids: [11, '../12'] });

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it.each(['remove_item', 'set_item_hidden', 'reorder_items'])(
    '%s refuses a list it does not know',
    async (name) => {
      const { client, requests } = await connect(withBio(crowdedBio));

      for (const list of ['badges', 'profile/aliases', '../imagehost']) {
        const args = { list, id: 11, ids: [11], hidden: true };
        expect((await call(client, name, args)).isError).toBe(true);
      }
      expect(requests).toEqual([]);
    },
  );

  it('accepts an id made of letters, digits, dashes and underscores', async () => {
    const { client, requests } = await connect();
    await call(client, 'remove_item', { list: 'tags', id: 'b7_e2-41' });

    expect(requests).toEqual([{ method: 'DELETE', path: '/api/bio/tags/b7_e2-41' }]);
  });
});
