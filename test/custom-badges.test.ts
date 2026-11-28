import { describe, expect, it } from 'vitest';
import { envelope, flightResponse, tempFiles } from './fixtures.js';
import { call, connect, done, type SentRequest } from './harness.js';

const LIST = '/bio/badges/custom';
const PAGE = '/bio/badges/custom/9';
const API = '/api/bio/badges/custom/9';

const owned = {
  id: 502,
  badge: 'Moon Club',
  customBadgeId: 9,
  customBadgeIcon: 'https://cdn.example/badges/9.png',
  color: '#ffcc00',
  hidden: false,
  href: '/bio/badges/custom/9',
  owner: null,
  createdAt: '$D2026-08-14T10:00:00.000Z',
  receivedAt: '$D2026-08-14T10:00:00.000Z',
};

const received = {
  id: 517,
  badge: 'Night Shift',
  customBadgeId: 23,
  customBadgeIcon: null,
  color: null,
  hidden: true,
  href: '/bio/badges/custom/23',
  owner: { username: 'Lamp', slug: 'lamp' },
  createdAt: '$D2026-03-02T18:30:00.000Z',
  receivedAt: '$D2026-11-20T07:45:00.000Z',
};

const user = (id: number, slug: string, flags: object = {}) => ({
  id,
  username: slug,
  slug,
  avatar: null,
  premium: false,
  verified: false,
  rich: false,
  owner: false,
  viewer: false,
  addedAt: '$D2026-11-02T08:15:00.000Z',
  ...flags,
});

const moth = user(502, 'moth', { owner: true, viewer: true });
const lamp = user(77, 'lamp');
const settings = {
  customBadgeId: 9,
  name: 'Moon Club',
  icon: owned.customBadgeIcon,
  hasPremium: true,
};
const holders = (users: object[], isOwner = true) => ({
  customBadgeId: 9,
  badgeName: 'Moon Club',
  isOwner,
  users,
});

/** The page of badge 9 as its owner sees it, with the given users. */
const badgePage = (...users: object[]) => flightResponse(settings, holders(users));

const at = tempFiles(['icon.png', 'icon.webp', 'icon.jpeg', 'icon.svg', 'clip.mp4']);

describe('get_custom_badges', () => {
  it('lists the badges the page carries, each with both of its ids', async () => {
    const { client, requests } = await connect(() => flightResponse({ owned: [owned] }));
    const { isError, text } = await call(client, 'get_custom_badges');

    expect(isError).toBe(false);
    expect(requests).toEqual([{ method: 'GET', path: LIST }]);
    expect(JSON.parse(text)).toEqual([
      {
        entry_id: 502,
        custom_badge_id: 9,
        name: 'Moon Club',
        icon: 'https://cdn.example/badges/9.png',
        color: '#ffcc00',
        hidden: false,
        owned: true,
        created_at: '2026-08-14T10:00:00.000Z',
        received_at: '2026-08-14T10:00:00.000Z',
      },
    ]);
  });

  it('includes a badge the user was given, from whichever list holds it, as not owned', async () => {
    const { client } = await connect(() =>
      flightResponse({ owned: [owned], received: [received] }),
    );
    const badges = JSON.parse((await call(client, 'get_custom_badges')).text);

    expect(badges).toHaveLength(2);
    expect(badges[1]).toEqual({
      entry_id: 517,
      custom_badge_id: 23,
      name: 'Night Shift',
      icon: null,
      color: null,
      hidden: true,
      owned: false,
      created_at: '2026-03-02T18:30:00.000Z',
      received_at: '2026-11-20T07:45:00.000Z',
    });
  });

  it('tells a given badge from an owned one when both sit in one list', async () => {
    const { client } = await connect(() => flightResponse({ owned: [received, owned] }));
    const badges = JSON.parse((await call(client, 'get_custom_badges')).text);

    expect(badges.map((badge: { owned: boolean }) => badge.owned)).toEqual([false, true]);
  });

  it('returns an empty list when the user has none', async () => {
    const { client } = await connect(() => flightResponse({ owned: [] }));
    const { isError, text } = await call(client, 'get_custom_badges');

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual([]);
  });

  it('says so when the page does not carry the list', async () => {
    const { client } = await connect(() => flightResponse({ defaults: { id: 1 } }));
    const { isError, text } = await call(client, 'get_custom_badges');

    expect(isError).toBe(true);
    expect(text).toContain('The page /bio/badges/custom does not carry the "owned"');
  });
});

describe('get_custom_badge', () => {
  it('reads the name, the icon and the users of the badge from its page', async () => {
    const { client, requests } = await connect(() => badgePage(moth, lamp));
    const { isError, text } = await call(client, 'get_custom_badge', { custom_badge_id: 9 });

    expect(isError).toBe(false);
    expect(requests).toEqual([{ method: 'GET', path: PAGE }]);
    expect(JSON.parse(text)).toEqual({
      custom_badge_id: 9,
      name: 'Moon Club',
      icon: 'https://cdn.example/badges/9.png',
      owned: true,
      users: [
        {
          entry_id: 502,
          username: 'moth',
          slug: 'moth',
          owner: true,
          you: true,
          added_at: '2026-11-02T08:15:00.000Z',
        },
        {
          entry_id: 77,
          username: 'lamp',
          slug: 'lamp',
          owner: false,
          you: false,
          added_at: '2026-11-02T08:15:00.000Z',
        },
      ],
    });
  });

  it('reads a badge the user was given, whose page has no settings', async () => {
    const mine = user(517, 'moth', { viewer: true });
    const { client } = await connect(() => flightResponse(holders([lamp, mine], false)));
    const badge = JSON.parse((await call(client, 'get_custom_badge', { custom_badge_id: 9 })).text);

    expect(badge).toMatchObject({ name: 'Moon Club', owned: false });
    expect(badge).not.toHaveProperty('icon');
    expect(badge.users[1]).toMatchObject({ entry_id: 517, you: true, owner: false });
  });

  it('points to the list when the page shows no badge', async () => {
    const { client } = await connect(() => flightResponse({ owned: [] }));
    const { isError, text } = await call(client, 'get_custom_badge', { custom_badge_id: 9 });

    expect(isError).toBe(true);
    expect(text).toBe(
      'The page of custom badge 9 shows no badge. Check the id against `get_custom_badges`. If ' +
        'the badge is listed there, fakecrime.bio has changed and fakecrime-mcp needs an update.',
    );
  });
});

describe('rename_custom_badge', () => {
  it('sends the new name to the badge', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'rename_custom_badge', {
      custom_badge_id: 9,
      name: 'Moon Society',
    });

    expect(isError).toBe(false);
    expect(text).toBe('Custom badge 9 is now named Moon Society.');
    expect(requests).toEqual([{ method: 'PATCH', path: API, body: { name: 'Moon Society' } }]);
  });

  it('relays what the site says to someone who does not own the badge', async () => {
    const { client } = await connect(() =>
      envelope(403, 'forbidden', 'Only the owner can edit this badge.'),
    );
    const { isError, text } = await call(client, 'rename_custom_badge', {
      custom_badge_id: 23,
      name: 'Mine now',
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (forbidden): Only the owner can edit this badge.',
    );
  });
});

describe('upload_custom_badge_icon', () => {
  it.each([
    ['icon.png', 'image/png'],
    ['icon.webp', 'image/webp'],
    ['icon.jpeg', 'image/jpeg'],
  ])('posts %s as the only part, file', async (name, type) => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'upload_custom_badge_icon', {
      custom_badge_id: 9,
      source: at(name),
    });

    expect(isError).toBe(false);
    expect(text).toBe('Uploaded. `get_custom_badge` has the new icon.');
    expect(requests).toEqual([
      {
        method: 'POST',
        path: `${API}/icon`,
        body: { file: { name, type, text: `bytes of ${name}` } },
      },
    ]);
  });

  it('returns the address of the icon when the site reports it', async () => {
    const { client } = await connect(() => done({ url: 'https://cdn.example/badges/9-2.png' }));
    const { text } = await call(client, 'upload_custom_badge_icon', {
      custom_badge_id: 9,
      source: at('icon.png'),
    });

    expect(JSON.parse(text)).toEqual({ url: 'https://cdn.example/badges/9-2.png' });
  });

  it.each(['icon.svg', 'clip.mp4'])('refuses %s and sends nothing', async (name) => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'upload_custom_badge_icon', {
      custom_badge_id: 9,
      source: at(name),
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      `"${name}" was refused: this upload takes png, jpg, jpeg, gif, webp files. Pass a file of ` +
        'one of these types.',
    );
    expect(requests).toEqual([]);
  });
});

describe('remove_custom_badge_icon', () => {
  it('deletes the icon of the badge', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'remove_custom_badge_icon', { custom_badge_id: 9 });

    expect(text).toBe('Removed the icon of custom badge 9.');
    expect(requests).toEqual([{ method: 'DELETE', path: `${API}/icon` }]);
  });
});

describe('add_custom_badge_user', () => {
  /** The badge page with `after` in place of `before` once something was written. */
  function giving(before: object[], after: object[], write: () => Response = done) {
    let users = before;
    return ({ method }: SentRequest) => {
      if (method === 'GET') return badgePage(...users);
      users = after;
      return write();
    };
  }

  it('sends the slug as the address and returns the entry id the user got', async () => {
    const { client, requests } = await connect(giving([moth], [moth, lamp]));
    const { isError, text } = await call(client, 'add_custom_badge_user', {
      custom_badge_id: 9,
      slug: 'lamp',
    });

    expect(isError).toBe(false);
    expect(text).toBe(
      'Gave custom badge 9 to lamp. The badge stays hidden on their page until they show it. ' +
        'Their entry id is 77.',
    );
    expect(requests).toEqual([
      { method: 'GET', path: PAGE },
      { method: 'POST', path: `${API}/users`, body: { address: 'lamp' } },
      { method: 'GET', path: PAGE },
    ]);
  });

  it('says that the entry id is not known when the page shows no new user', async () => {
    const { client } = await connect(giving([moth], [moth]));
    const { isError, text } = await call(client, 'add_custom_badge_user', {
      custom_badge_id: 9,
      slug: 'lamp',
    });

    expect(isError).toBe(false);
    expect(text).toBe(
      'Gave custom badge 9 to lamp. The badge stays hidden on their page until they show it. ' +
        'Their entry id could not be told; `get_custom_badge` lists the users with theirs.',
    );
  });

  it('reports the badge as given when its page cannot be read afterwards', async () => {
    let given = false;
    const { client, requests } = await connect(({ method }: SentRequest) => {
      if (method !== 'GET') given = true;
      else if (given) return new Response('oops', { status: 502 });
      return method === 'GET' ? badgePage(moth) : done();
    });
    const { isError, text } = await call(client, 'add_custom_badge_user', {
      custom_badge_id: 9,
      slug: 'lamp',
    });

    expect(isError).toBe(false);
    expect(text).toContain('Gave custom badge 9 to lamp.');
    expect(requests).toHaveLength(3);
  });

  it('relays the refusal of an eleventh user', async () => {
    const full = () => envelope(403, 'limitReached', 'This badge already has 10 users.');
    const { client } = await connect(giving([moth], [moth], full));
    const { isError, text } = await call(client, 'add_custom_badge_user', {
      custom_badge_id: 9,
      slug: 'lamp',
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (limitReached): This badge already has 10 users.',
    );
  });
});

describe('remove_custom_badge_user', () => {
  it('deletes the entry of the user from the badge', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'remove_custom_badge_user', {
      custom_badge_id: 9,
      entry_id: 77,
    });

    expect(isError).toBe(false);
    expect(text).toBe('Removed entry 77 from custom badge 9.');
    expect(requests).toEqual([{ method: 'DELETE', path: `${API}/users/77` }]);
  });
});

describe('the two ids of a custom badge', () => {
  const WITH_BADGE_ID: [string, Record<string, unknown>][] = [
    ['get_custom_badge', {}],
    ['rename_custom_badge', { name: 'x' }],
    ['upload_custom_badge_icon', { source: 'https://cdn.example/icon.png' }],
    ['remove_custom_badge_icon', {}],
    ['add_custom_badge_user', { slug: 'lamp' }],
    ['remove_custom_badge_user', { entry_id: 77 }],
  ];

  it.each(WITH_BADGE_ID)(
    '%s refuses a badge id that would change the route',
    async (name, args) => {
      const { client, requests } = await connect();

      for (const custom_badge_id of ['..', '9/users', '9/icon', '9?x=1', '../9', ' 9', '']) {
        expect((await call(client, name, { ...args, custom_badge_id })).isError).toBe(true);
      }
      expect(requests).toEqual([]);
    },
  );

  it('remove_custom_badge_user refuses an entry id that would change the route', async () => {
    const { client, requests } = await connect();

    for (const entry_id of ['..', '77/..', '../icon', '']) {
      const args = { custom_badge_id: 9, entry_id };
      expect((await call(client, 'remove_custom_badge_user', args)).isError).toBe(true);
    }
    expect(requests).toEqual([]);
  });

  it.each(WITH_BADGE_ID)('%s says which id it takes and which it does not', async (name) => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const properties = tools.find((listed) => listed.name === name)?.inputSchema.properties;
    const { description } = (properties as Record<string, { description: string }>)
      .custom_badge_id as { description: string };

    expect(description).toContain('`custom_badge_id` in `get_custom_badges`');
    expect(description).toContain('not the `entry_id`');
    expect(description).toContain('`set_badge_hidden`, `set_badge_color` and `reorder_badges`');
  });

  it('are both explained where the badges are listed', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const description = tools.find((listed) => listed.name === 'get_custom_badges')?.description;

    expect(description).toContain('`entry_id` is');
    expect(description).toContain('`custom_badge_id` is the badge itself');
  });

  it('are named in the warning that leaving a badge cannot be undone', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const description = tools.find(
      (listed) => listed.name === 'remove_custom_badge_user',
    )?.description;

    expect(description).toContain('They cannot undo that themselves');
  });
});
