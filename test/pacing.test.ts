import { describe, expect, it } from 'vitest';
import { FakecrimeClient } from '../src/fakecrime/client.js';
import { EdgeBlockedError, PacingError } from '../src/fakecrime/errors.js';
import { paced, type Clock } from '../src/fakecrime/pacing.js';
import type { WireRequest, WireResponse } from '../src/fakecrime/transport.js';
import { envelope, wire } from './fixtures.js';

const START = Date.UTC(2026, 10, 27, 12, 0, 0);

const REQUEST: WireRequest = {
  method: 'GET',
  path: '/api/session',
  headers: {},
  timeoutMs: 1_000,
};
const ANSWERED_BY = 'https://fakecrime.bio/api/session';

const ok = () => wire(envelope(200, 'ok', 'Done.'));
const tooMany = (headers: Record<string, string> = {}): WireResponse => ({
  status: 429,
  headers,
  url: ANSWERED_BY,
  text: '',
});
const edgeRefusal = (headers: Record<string, string> = {}): WireResponse => ({
  status: 403,
  headers: { 'content-type': 'text/html; charset=UTF-8', ...headers },
  url: ANSWERED_BY,
  text: '<html>Access Denied</html>',
});

const SLOW_DOWN = (seconds: number) =>
  'fakecrime.bio answered that it is getting too many requests. This server sends it nothing ' +
  `for the next ${seconds} seconds. Wait that long, then continue.`;
const ON_HOLD = (seconds: number, reason: string) =>
  `Requests to fakecrime.bio are on hold for another ${seconds} seconds because ${reason}. ` +
  'This call was not sent. Wait that long, then continue.';
const ASKED = 'the site asked this server to slow down';
const REFUSED = "the site's protection refused a request";

/**
 * A paced transport on a clock that only moves when something sleeps on it, so nothing here takes
 * real time. `sentAt` holds the milliseconds since the start at which each request went out.
 */
function setup(respond: () => WireResponse | Promise<WireResponse> = ok) {
  let time = START;
  const clock: Clock = {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
    },
  };
  const sentAt: number[] = [];
  const transport = paced(async () => {
    sentAt.push(time - START);
    return respond();
  }, clock);
  const advance = (ms: number) => {
    time += ms;
  };
  return { transport, sentAt, advance };
}

const failure = (call: Promise<unknown>) =>
  call.then(
    () => {
      throw new Error('Expected the call to fail.');
    },
    (error: Error) => error,
  );

describe('the token bucket', () => {
  it('sends a burst of 5 at once, then one every 2 seconds', async () => {
    const { transport, sentAt } = setup();
    for (let call = 0; call < 8; call++) await transport(REQUEST);

    expect(sentAt).toEqual([0, 0, 0, 0, 0, 2_000, 4_000, 6_000]);
  });

  it('paces calls made in the same moment the same way', async () => {
    const { transport, sentAt } = setup();
    await Promise.all(Array.from({ length: 8 }, () => transport(REQUEST)));

    expect(sentAt).toEqual([0, 0, 0, 0, 0, 2_000, 4_000, 6_000]);
  });

  it('refills while idle, and never beyond the burst', async () => {
    const { transport, sentAt, advance } = setup();
    for (let call = 0; call < 5; call++) await transport(REQUEST);

    advance(4_000);
    for (let call = 0; call < 3; call++) await transport(REQUEST);
    expect(sentAt.slice(5)).toEqual([4_000, 4_000, 6_000]);

    advance(600_000);
    for (let call = 0; call < 6; call++) await transport(REQUEST);
    expect(sentAt.slice(8)).toEqual([606_000, 606_000, 606_000, 606_000, 606_000, 608_000]);
  });
});

describe('single flight', () => {
  it('starts a request only when the one before it has finished', async () => {
    const events: string[] = [];
    let count = 0;
    const transport = paced(async () => {
      const id = ++count;
      events.push(`start ${id}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      events.push(`end ${id}`);
      return ok();
    });
    await Promise.all([transport(REQUEST), transport(REQUEST), transport(REQUEST)]);

    expect(events).toEqual(['start 1', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3']);
  });

  it('goes on with the next request after one fails', async () => {
    let first = true;
    const { transport, sentAt } = setup(() => {
      if (!first) return ok();
      first = false;
      throw new Error('socket hang up');
    });
    const results = await Promise.allSettled([transport(REQUEST), transport(REQUEST)]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'fulfilled']);
    expect(sentAt).toHaveLength(2);
  });
});

describe('the 30 second ceiling', () => {
  it('refuses a call that would wait longer, and does not send it', async () => {
    const { transport, sentAt, advance } = setup();
    const results = await Promise.allSettled(Array.from({ length: 21 }, () => transport(REQUEST)));

    expect(results.slice(0, 20).map((result) => result.status)).toEqual(
      Array.from({ length: 20 }, () => 'fulfilled'),
    );
    const refused = (results[20] as PromiseRejectedResult).reason as Error;
    expect(refused).toBeInstanceOf(PacingError);
    expect(refused.message).toBe(
      'fakecrime-mcp paces its requests to fakecrime.bio, and this one would have waited more ' +
        'than 30 seconds for its turn. It was not sent. Make fewer calls at once and continue ' +
        'in a moment.',
    );
    expect(sentAt).toHaveLength(20);
    expect(sentAt.at(-1)).toBe(30_000);

    advance(2_000);
    await transport(REQUEST);
    expect(sentAt.at(-1)).toBe(32_000);
  });
});

describe('when the site says to slow down', () => {
  it.each([
    ['a number of seconds', '7', 7],
    ['an HTTP date', new Date(START + 90_000).toUTCString(), 90],
    ['nothing', undefined, 30],
    ['something unreadable', 'soon', 30],
    ['more than five minutes', '3600', 300],
  ])('holds for what Retry-After gives as %s', async (_name, header, seconds) => {
    let limited = true;
    const { transport, sentAt, advance } = setup(() =>
      limited ? tooMany(header === undefined ? {} : { 'retry-after': header }) : ok(),
    );

    const answer = await failure(transport(REQUEST));
    expect(answer).toBeInstanceOf(PacingError);
    expect(answer.message).toBe(SLOW_DOWN(seconds));

    advance(1_000);
    const held = await failure(transport(REQUEST));
    expect(held).toBeInstanceOf(PacingError);
    expect(held.message).toBe(ON_HOLD(seconds - 1, ASKED));
    expect(sentAt).toHaveLength(1);

    limited = false;
    advance(seconds * 1_000 - 1_000);
    await expect(transport(REQUEST)).resolves.toMatchObject({ status: 200 });
    expect(sentAt).toHaveLength(2);
  });

  it.each(['tooManyRequests', 'rateLimited'])(
    'takes an envelope with the code %s the same way as HTTP 429',
    async (code) => {
      const { transport, sentAt } = setup(() => wire(envelope(400, code, 'Slow down.')));

      expect((await failure(transport(REQUEST))).message).toBe(SLOW_DOWN(30));
      expect((await failure(transport(REQUEST))).message).toBe(ON_HOLD(30, ASKED));
      expect(sentAt).toHaveLength(1);
    },
  );

  it('passes every other error answer through', async () => {
    const { transport, sentAt } = setup(() =>
      wire(envelope(422, 'required', 'This field is required.')),
    );

    await expect(transport(REQUEST)).resolves.toMatchObject({ status: 422 });
    await expect(transport(REQUEST)).resolves.toMatchObject({ status: 422 });
    expect(sentAt).toHaveLength(2);
  });

  it('does not send the calls that were waiting when the hold began', async () => {
    let first = true;
    const { transport, sentAt } = setup(() => {
      if (!first) return ok();
      first = false;
      return tooMany();
    });
    const errors = await Promise.all([
      failure(transport(REQUEST)),
      failure(transport(REQUEST)),
      failure(transport(REQUEST)),
    ]);

    expect(errors.map((error) => error.message)).toEqual([
      SLOW_DOWN(30),
      ON_HOLD(30, ASKED),
      ON_HOLD(30, ASKED),
    ]);
    expect(sentAt).toHaveLength(1);
  });
});

describe('when the edge refuses a request', () => {
  it.each([
    ['a browser check', edgeRefusal({ 'cf-mitigated': 'challenge' })],
    ['a plain block', edgeRefusal()],
  ])('holds for 60 seconds after %s', async (_name, refusal) => {
    let refused = true;
    const { transport, sentAt, advance } = setup(() => (refused ? refusal : ok()));

    await expect(transport(REQUEST)).resolves.toMatchObject({ status: 403 });
    expect((await failure(transport(REQUEST))).message).toBe(ON_HOLD(60, REFUSED));

    advance(59_000);
    expect((await failure(transport(REQUEST))).message).toBe(ON_HOLD(1, REFUSED));
    expect(sentAt).toHaveLength(1);

    refused = false;
    advance(1_000);
    await expect(transport(REQUEST)).resolves.toMatchObject({ status: 200 });
  });
});

describe('one limiter for several clients', () => {
  const clients = (transport: ReturnType<typeof paced>) => [
    new FakecrimeClient(transport),
    new FakecrimeClient(transport),
  ];

  it('counts the requests of all of them against one bucket', async () => {
    const { transport, sentAt } = setup();
    const [one, two] = clients(transport);

    for (let call = 0; call < 3; call++) await one?.session();
    for (let call = 0; call < 3; call++) await two?.session();

    expect(sentAt).toEqual([0, 0, 0, 0, 0, 2_000]);
  });

  it('holds all of them when one is told to slow down', async () => {
    const { transport, sentAt } = setup(() => tooMany({ 'retry-after': '45' }));
    const [one, two] = clients(transport);

    await expect(one?.session()).rejects.toThrow(SLOW_DOWN(45));
    await expect(two?.session()).rejects.toThrow(ON_HOLD(45, ASKED));
    expect(sentAt).toHaveLength(1);
  });

  it('holds all of them after a challenge, which the client that got it reports as such', async () => {
    const { transport, sentAt } = setup(() => edgeRefusal({ 'cf-mitigated': 'challenge' }));
    const [one, two] = clients(transport);

    const challenged = await failure(one?.bio() ?? Promise.resolve());
    expect(challenged).toBeInstanceOf(EdgeBlockedError);
    expect(challenged.message).toContain('browser check');

    const held = await failure(two?.bio() ?? Promise.resolve());
    expect(held).toBeInstanceOf(PacingError);
    expect(held.message).toBe(ON_HOLD(60, REFUSED));
    expect(sentAt).toHaveLength(1);
  });
});
