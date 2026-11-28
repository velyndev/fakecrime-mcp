import { describe, expect, it } from 'vitest';
import type { Bio, BioBadge } from '../src/fakecrime/types.js';
import { sampleBio } from './fixtures.js';
import { call, connect, FIELD_NOT_NAMED, invalid, withBio } from './harness.js';

const badge = (id: number): BioBadge => ({
  id,
  badge: `Badge ${id}`,
  custom_badge_id: null,
  custom_badge_icon: null,
  color: null,
  hidden_at: null,
});

const bio: Bio = { ...sampleBio, badges: [501, 502, 503, 504, 505].map(badge) };

/** Serves the bio for reads and answers every write with `write`. */
const connectWithBadges = (write?: () => Response) => connect(withBio(bio, write));

describe('reorder_badges', () => {
  it('puts the given ids first and keeps the rest in their current order', async () => {
    const { client, requests } = await connectWithBadges();
    const { isError, text } = await call(client, 'reorder_badges', { ids: [504, 502] });

    expect(isError).toBe(false);
    expect(JSON.parse(text)).toEqual({ order: [504, 502, 501, 503, 505] });
    expect(requests).toEqual([
      { method: 'GET', path: '/bio/customization' },
      { method: 'PATCH', path: '/api/bio/badges/order', body: [504, 502, 501, 503, 505] },
    ]);
  });

  it('rejects an id that is not a badge without writing', async () => {
    const { client, requests } = await connectWithBadges();
    const { isError, text } = await call(client, 'reorder_badges', { ids: [504, 11] });

    expect(isError).toBe(true);
    expect(text).toBe(
      'There is no item with id 11 in badges. The badges section of `get_bio` lists the current ids.',
    );
    expect(requests).toEqual([{ method: 'GET', path: '/bio/customization' }]);
  });
});

describe('set_badge_hidden', () => {
  it.each([
    [true, 'Badge 502 is now hidden.'],
    [false, 'Badge 502 is now shown.'],
  ])('sends hidden=%s as the status of the badge', async (hidden, confirmation) => {
    const { client, requests } = await connectWithBadges();
    const { text } = await call(client, 'set_badge_hidden', { id: 502, hidden });

    expect(text).toBe(confirmation);
    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio/badges/502/status', body: { hidden } },
    ]);
  });
});

describe('set_badge_color', () => {
  it('sets a color', async () => {
    const { client, requests } = await connectWithBadges();
    const { text } = await call(client, 'set_badge_color', { id: 502, color: '#00ff88' });

    expect(text).toBe('Badge 502 is now #00ff88.');
    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio/badges/502', body: { color: '#00ff88' } },
    ]);
  });

  it('resets the color with null', async () => {
    const { client, requests } = await connectWithBadges();
    const { text } = await call(client, 'set_badge_color', { id: 502, color: null });

    expect(text).toBe('Badge 502 is back to its default color.');
    expect(requests).toEqual([
      { method: 'PATCH', path: '/api/bio/badges/502', body: { color: null } },
    ]);
  });

  it('requires the color argument, so that leaving it out is not read as a reset', async () => {
    const { client, requests } = await connectWithBadges();

    expect((await call(client, 'set_badge_color', { id: 502 })).isError).toBe(true);
    expect(requests).toEqual([]);
  });

  it('relays a validation error in the words of the site, which names no field', async () => {
    const { client } = await connectWithBadges(() => invalid());
    const { isError, text } = await call(client, 'set_badge_color', { id: 501, color: '#00ff88' });

    expect(isError).toBe(true);
    expect(text).toBe(
      `fakecrime.bio rejected the request (required): This field is required. ${FIELD_NOT_NAMED}`,
    );
  });
});

describe('sync_discord_badges', () => {
  it('posts to the sync route without a body', async () => {
    const { client, requests } = await connectWithBadges();
    const { isError, text } = await call(client, 'sync_discord_badges');

    expect(isError).toBe(false);
    expect(text).toBe('Synced the badges with Discord.');
    expect(requests).toEqual([{ method: 'POST', path: '/api/bio/badges/sync' }]);
  });
});

describe('badge ids', () => {
  it.each([
    ['set_badge_hidden', { hidden: true }],
    ['set_badge_color', { color: null }],
  ])('%s refuses an id that would change the route', async (name, args) => {
    const { client, requests } = await connectWithBadges();

    for (const id of ['..', '../order', '502/status', '502?x=1', '']) {
      expect((await call(client, name, { ...args, id })).isError).toBe(true);
    }
    expect(requests).toEqual([]);
  });

  it('reorder_badges refuses an id that would change the route', async () => {
    const { client, requests } = await connectWithBadges();

    expect((await call(client, 'reorder_badges', { ids: ['../sync'] })).isError).toBe(true);
    expect(requests).toEqual([]);
  });
});
