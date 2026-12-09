import { describe, expect, it } from 'vitest';
import { envelope, sampleBio } from './fixtures.js';
import { call, changingBio, connect, done, FIELD_NOT_NAMED, invalid, withBio } from './harness.js';

describe('update_profile', () => {
  it('sends only the given fields', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'update_profile', {
      location: 'Attic',
      join_date: 'Year',
    });

    expect(isError).toBe(false);
    expect(text).toBe('Updated location, join_date.');
    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio/profile', body: { location: 'Attic', join_date: 'Year' } },
    ]);
  });

  it('gives the new page address when the slug changes', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'update_profile', { username: 'Lantern', slug: 'lantern' });

    expect(text).toBe('Updated username, slug. The page is now at https://fakecrime.bio/lantern.');
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/bio/profile',
        body: { username: 'Lantern', slug: 'lantern' },
      },
    ]);
  });

  it('rejects a call without fields before any request', async () => {
    const { client, requests } = await connect();
    const { isError, text } = await call(client, 'update_profile');

    expect(isError).toBe(true);
    expect(text).toBe('Nothing to change. Pass at least one field.');
    expect(requests).toEqual([]);
  });

  it('relays a validation error in the words of the site, which names no field', async () => {
    const { client } = await connect(() => invalid());
    const { isError, text } = await call(client, 'update_profile', { slug: 'lamp' });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
  });

  it('clears a text field with an empty value', async () => {
    const { client, requests } = await connect();
    await call(client, 'update_profile', { location: '' });

    expect(requests[0]?.body).toEqual({ location: '' });
  });
});

describe('update_visibility', () => {
  it('saves the reveal screen switch with the bio settings, as the dashboard does', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'update_visibility', {
      views_position: 'Page Top Left',
      show_reveal_screen: false,
      hide_watermark: true,
    });

    expect(text).toBe('Updated views_position, show_reveal_screen, hide_watermark.');
    expect(requests).toEqual([
      {
        method: 'PATCH',
        path: '/api/bio/visibility',
        body: { views_position: 'Page Top Left', hide_watermark: true },
      },
      { method: 'PATCH', path: '/api/bio', body: { show_reveal_screen: false } },
    ]);
  });

  it('sends the reveal screen switch alone in one request', async () => {
    const { client, requests } = await connect();
    await call(client, 'update_visibility', { show_reveal_screen: true });

    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio', body: { show_reveal_screen: true } },
    ]);
  });

  it('says what was saved when the reveal screen switch fails after the rest', async () => {
    const { client } = await connect(({ path }) =>
      path === '/api/bio'
        ? envelope(403, 'premiumRequired', 'This option requires Premium.')
        : done(),
    );
    const { isError, text } = await call(client, 'update_visibility', {
      hide_watermark: true,
      show_reveal_screen: false,
    });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (premiumRequired): This option requires Premium. ' +
        'This error concerns show_reveal_screen only. Already saved: hide_watermark.',
    );
  });

  it('rejects a call without fields before any request', async () => {
    const { client, requests } = await connect();
    const { isError } = await call(client, 'update_visibility');

    expect(isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('relays a refusal in the words of the site', async () => {
    const { client } = await connect(() =>
      envelope(403, 'premiumRequired', 'This option requires Premium.'),
    );
    const { isError, text } = await call(client, 'update_visibility', { hide_watermark: true });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (premiumRequired): This option requires Premium.',
    );
  });
});

describe('add_alias', () => {
  const withPorch = { ...sampleBio, aliases: [...sampleBio.aliases, { id: 8, name: 'porch' }] };

  it('creates the alias and returns the id it finds for it, with its address', async () => {
    const { client, requests } = await connect(changingBio(sampleBio, withPorch));
    const { isError, text } = await call(client, 'add_alias', { alias: 'porch' });

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual({ id: 8, url: 'https://fakecrime.bio/porch' });
    expect(requests).toEqual([
      { method: 'GET', path: '/bio/customization' },
      { method: 'POST', path: '/api/bio/profile/aliases', body: { alias: 'porch' } },
      { method: 'GET', path: '/bio/customization' },
    ]);
  });

  it('says so when the id of the new alias cannot be told', async () => {
    const { client } = await connect(withBio(sampleBio));
    const { isError, text } = await call(client, 'add_alias', { alias: 'porch' });

    expect(isError).toBe(false);
    expect(text).toBe(
      'Added the alias porch. The page is also reachable at https://fakecrime.bio/porch. Its ' +
        'id could not be told; the profile section of `get_bio` lists the aliases with their ids.',
    );
  });

  it('relays a refused name in the words of the site', async () => {
    const { client, requests } = await connect(
      withBio(sampleBio, () => envelope(409, 'conflict', 'This alias is already taken.')),
    );
    const { isError, text } = await call(client, 'add_alias', { alias: 'porch' });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (conflict): This alias is already taken.',
    );
    expect(requests).toHaveLength(2);
  });
});

describe('rename_alias', () => {
  it('sends the new name to the alias', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'rename_alias', { id: 7, alias: 'porch' });

    expect(text).toContain('https://fakecrime.bio/porch');
    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio/profile/aliases/7', body: { alias: 'porch' } },
    ]);
  });
});

describe('remove_alias', () => {
  it('deletes the alias', async () => {
    const { client, requests } = await connect();
    const { text } = await call(client, 'remove_alias', { id: 7 });

    expect(text).toBe('Removed alias 7.');
    expect(requests).toEqual([{ method: 'DELETE', path: '/api/bio/profile/aliases/7' }]);
  });

  it.each(['../7', '7/swap', '..', ''])(
    'refuses the id %j, which is not a single path segment',
    async (id) => {
      const { client, requests } = await connect();
      const { isError } = await call(client, 'remove_alias', { id });

      expect(isError).toBe(true);
      expect(requests).toEqual([]);
    },
  );
});

describe('swap_alias_with_slug', () => {
  const site = withBio(sampleBio);

  it('swaps and gives the new page address', async () => {
    const { client, requests } = await connect(site);
    const { isError, text } = await call(client, 'swap_alias_with_slug', { id: 7 });

    expect(isError).toBe(false);
    expect(text).toBe(
      'The page is now at https://fakecrime.bio/lamp. Its former slug, moth, is now an alias.',
    );
    expect(requests).toEqual([
      { method: 'GET', path: '/bio/customization' },
      { method: 'POST', path: '/api/bio/profile/aliases/7/swap' },
    ]);
  });

  it('finds the alias when its id is given as text', async () => {
    const { client, requests } = await connect(site);
    const { isError } = await call(client, 'swap_alias_with_slug', { id: '7' });

    expect(isError).toBe(false);
    expect(requests).toHaveLength(2);
  });

  it('does not swap when no alias has the id', async () => {
    const { client, requests } = await connect(site);
    const { isError, text } = await call(client, 'swap_alias_with_slug', { id: 8 });

    expect(isError).toBe(true);
    expect(text).toContain('no alias with id 8');
    expect(requests).toEqual([{ method: 'GET', path: '/bio/customization' }]);
  });

  it('relays a refused swap without naming a new address', async () => {
    const { client } = await connect(
      withBio(sampleBio, () =>
        envelope(409, 'conflict', 'This alias cannot be swapped right now.'),
      ),
    );
    const { isError, text } = await call(client, 'swap_alias_with_slug', { id: 7 });

    expect(isError).toBe(true);
    expect(text).toBe(
      'fakecrime.bio rejected the request (conflict): This alias cannot be swapped right now.',
    );
  });
});

describe('descriptions', () => {
  it('state what a change of the page address does', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    const description = (name: string) => tools.find((listed) => listed.name === name)?.description;

    expect(description('update_profile')).toContain('frees the old one immediately');
    expect(description('swap_alias_with_slug')).toContain("changes the page's main URL");
  });
});
