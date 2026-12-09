import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUNDLED } from '../src/extension.js';
import { FakecrimeClient } from '../src/fakecrime/client.js';
import {
  ApiError,
  EdgeBlockedError,
  FakecrimeError,
  LayoutError,
  NotConnectedError,
  NotLoggedInError,
  UnavailableError,
} from '../src/fakecrime/errors.js';
import type { Transport, WireRequest } from '../src/fakecrime/transport.js';
import {
  envelope,
  flightResponse,
  loginRedirect,
  redirectedPage,
  sampleBio,
  sampleOptions,
  wire,
} from './fixtures.js';

function clientAnswering(respond: () => Response | Promise<Response>) {
  const transport = vi.fn<Transport>(async () => wire(await respond()));
  return { client: new FakecrimeClient(transport), transport };
}

function sentRequest(transport: ReturnType<typeof vi.fn<Transport>>): WireRequest {
  const [request] = transport.mock.calls[0] ?? [];
  if (!request) throw new Error('Nothing was sent.');
  return request;
}

function edgeBlock(headers: Record<string, string> = {}): Response {
  return new Response('<html><body>Access Denied</body></html>', {
    status: 403,
    headers: { 'content-type': 'text/html; charset=UTF-8', ...headers },
  });
}

const edgeChallenge = () => edgeBlock({ 'cf-mitigated': 'challenge' });

const customizationPage = () => flightResponse({ defaults: sampleBio, options: sampleOptions });

describe('send', () => {
  it('returns the data of a successful envelope', async () => {
    const { client } = clientAnswering(() => envelope(200, 'ok', 'Done.', { id: 12 }));
    await expect(client.send('POST', '/api/bio/tags', { json: { tag: 'night' } })).resolves.toEqual(
      { id: 12 },
    );
  });

  it('sends a JSON body as text and names its type', async () => {
    const { client, transport } = clientAnswering(() => envelope(200, 'ok', 'Done.'));
    await client.send('PATCH', '/api/bio/profile', { json: { location: 'Attic' } });

    expect(sentRequest(transport)).toEqual({
      method: 'PATCH',
      path: '/api/bio/profile',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{"location":"Attic"}',
      timeoutMs: 15_000,
    });
  });

  it('hands a form over as it is, leaves its type to the browser and gives it 120 seconds', async () => {
    const { client, transport } = clientAnswering(() => envelope(200, 'ok', 'Done.'));
    const form = new FormData();
    form.set('file', new Blob(['png']), 'avatar.png');
    await client.send('POST', '/api/bio/customization/avatar', { form });

    const { headers, body, timeoutMs } = sentRequest(transport);
    expect(body).toBe(form);
    expect(headers).toEqual({ Accept: 'application/json' });
    expect(timeoutMs).toBe(120_000);
  });

  it('names one header and no body for a read', async () => {
    const { client, transport } = clientAnswering(() => envelope(200, 'ok', 'Done.'));
    await client.send('GET', '/api/session');

    const { path, headers, body } = sentRequest(transport);
    expect(path).toBe('/api/session');
    expect(headers).toEqual({ Accept: 'application/json' });
    expect(body).toBeUndefined();
  });

  it('throws an ApiError with the status, the code and the message of the site', async () => {
    const { client, transport } = clientAnswering(() =>
      envelope(422, 'required', 'This field is required.'),
    );

    const error = await client
      .send('PATCH', '/api/bio/metadata/embed', { json: { title: 'Moth' } })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 422,
      code: 'required',
      message: 'This field is required.',
    });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('reports a 403 with an HTML body as a block by the edge', async () => {
    const { client } = clientAnswering(edgeBlock);
    const error = await client.send('GET', '/api/session').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EdgeBlockedError);
    expect((error as Error).message).toBe(
      'fakecrime.bio refused the request to /api/session before it reached the site (HTTP 403). ' +
        'This is a block by the protection in front of the site. Check that fakecrime.bio opens ' +
        'in the browser that has the fakecrime-mcp extension, then try again later. ' +
        'It is not a login problem, so signing in again will not help.',
    );
  });

  it('reports a 403 that asks for a browser check as a challenge to complete in the browser', async () => {
    const { client } = clientAnswering(edgeChallenge);
    const error = await client.send('GET', '/api/session').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(EdgeBlockedError);
    expect((error as Error).message).toBe(
      'fakecrime.bio answered the request to /api/session with a browser check (HTTP 403). ' +
        'Open fakecrime.bio in the browser that has the fakecrime-mcp extension and complete ' +
        'the check there, then try again. ' +
        'It is not a login problem, so signing in again will not help.',
    );
  });

  it('keeps a JSON 403 as an API error', async () => {
    const { client } = clientAnswering(() =>
      envelope(403, 'forbidden', 'This request is not allowed.'),
    );
    await expect(client.send('PATCH', '/api/bio', { json: {} })).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('reports a body that is not an envelope as unavailable', async () => {
    const { client } = clientAnswering(
      () => new Response('<html>Bad gateway</html>', { status: 502 }),
    );
    await expect(client.send('GET', '/api/session')).rejects.toThrow(/HTTP 502/);
  });

  it('does not send a failed write again', async () => {
    const transport = vi.fn<Transport>(async () => {
      throw new Error('socket hang up');
    });
    const client = new FakecrimeClient(transport);

    await expect(
      client.send('POST', '/api/bio/tags', { json: { tag: 'a' } }),
    ).rejects.toBeInstanceOf(UnavailableError);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('passes on what the bridge reports about the extension', async () => {
    const { client } = clientAnswering(() => Promise.reject(new NotConnectedError()));

    await expect(client.send('GET', '/api/session')).rejects.toThrow(
      'The fakecrime-mcp browser extension is not connected. Open the browser where you are ' +
        'signed in to fakecrime.bio and check on its extensions page that fakecrime-mcp is ' +
        'installed and switched on, then try again. To install it, switch on Developer mode ' +
        `there, click "Load unpacked" and choose ${BUNDLED}.`,
    );
  });
});

describe('session', () => {
  it('returns the account of a signed-in browser and null for a signed-out one', async () => {
    const account = { username: 'Moth', slug: 'moth', avatar: null };
    const signedIn = clientAnswering(() => envelope(200, 'ok', 'Done.', account));
    const signedOut = clientAnswering(() => envelope(200, 'ok', 'Done.', null));

    await expect(signedIn.client.session()).resolves.toEqual(account);
    await expect(signedOut.client.session()).resolves.toBeNull();
  });
});

describe('page', () => {
  it('asks for the flight payload', async () => {
    const { client, transport } = clientAnswering(() => flightResponse({ defaults: sampleBio }));
    await client.page('/bio/links');

    expect(sentRequest(transport)).toEqual({
      method: 'GET',
      path: '/bio/links?_rsc',
      headers: { Accept: 'text/x-component', RSC: '1' },
      body: undefined,
      timeoutMs: 15_000,
    });
  });

  it('reports an edge block', async () => {
    const { client } = clientAnswering(edgeBlock);
    await expect(client.page('/bio/customization')).rejects.toBeInstanceOf(EdgeBlockedError);
  });
});

describe('a signed-out browser', () => {
  const SIGN_IN =
    'The browser is signed out of fakecrime.bio. Sign in to fakecrime.bio in the browser that ' +
    'has the fakecrime-mcp extension, then try again.';

  it('is recognised when the answer comes from the login page', async () => {
    const { client } = clientAnswering(loginRedirect);

    for (const read of [
      () => client.page('/bio/customization'),
      () => client.bio(),
      () => client.send('PATCH', '/api/bio', { json: { layout: 'Split' } }),
    ]) {
      const error = await read().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(NotLoggedInError);
      expect((error as Error).message).toBe(SIGN_IN);
    }
  });

  it('is recognised when the page redirects to the login in its payload', async () => {
    const { client, transport } = clientAnswering(() => redirectedPage());

    for (const read of [
      () => client.page('/imagehost/configuration'),
      () => client.bio(),
      () => client.options(),
    ]) {
      const error = await read().catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(NotLoggedInError);
      expect((error as Error).message).toBe(SIGN_IN);
    }
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('is not assumed when the payload redirects somewhere else', async () => {
    const { client } = clientAnswering(() => redirectedPage('/bio/links'));

    await expect(client.page('/bio/customization')).resolves.toContain('NEXT_REDIRECT');
    await expect(client.bio()).rejects.toBeInstanceOf(LayoutError);
  });

  it('is not assumed for an error row of another kind', async () => {
    const page = [
      '0:{"b":"build-7f3a"}',
      '7:E{"digest":"3912847561"}',
      '8:E{"digest":"NEXT_NOT_FOUND"}',
      '',
    ].join('\n');
    const { client } = clientAnswering(
      () => new Response(page, { headers: { 'content-type': 'text/x-component' } }),
    );

    await expect(client.bio()).rejects.toBeInstanceOf(LayoutError);
  });

  it('is not read out of text that only quotes such a row', async () => {
    const description = 'see "digest":"NEXT_REDIRECT;replace;/login;307;" in the docs';
    const { client } = clientAnswering(() =>
      flightResponse({ defaults: { ...sampleBio, description } }),
    );

    await expect(client.bio()).resolves.toMatchObject({ description });
  });
});

describe('bio and options', () => {
  it('reads the bio object from the customization page', async () => {
    const { client, transport } = clientAnswering(customizationPage);

    await expect(client.bio()).resolves.toEqual(sampleBio);
    expect(sentRequest(transport).path).toBe('/bio/customization?_rsc');
  });

  it('returns the values of each choice list under the name the site gives it', async () => {
    const { client } = clientAnswering(customizationPage);
    const lists = await client.options();

    expect(Object.keys(lists)).toEqual(Object.keys(sampleOptions));
    expect(lists).toMatchObject({
      layout: ['Default', 'Simple', 'Split'],
      borderStyle: ['Dashed', 'Solid'],
      musicPlayer: ['None', 'Top Bar'],
      avatarDecoration: ['None', 'Moon Halo'],
    });
  });

  it('keeps the value of a choice, not the label the site shows for it', async () => {
    const { client } = clientAnswering(customizationPage);

    expect((await client.options()).pageOverlayArea).toEqual(['Full Page', 'Background']);
  });

  it('throws a LayoutError when the page lacks the prop', async () => {
    const { client } = clientAnswering(() => flightResponse({ defaults: { sub_domain: 'moth' } }));

    await expect(client.bio()).rejects.toBeInstanceOf(LayoutError);
    await expect(client.options()).rejects.toBeInstanceOf(LayoutError);
  });
});

describe('the kept bio page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('serves the bio and the options from one read within 10 seconds', async () => {
    const { client, transport } = clientAnswering(customizationPage);

    await client.bio();
    vi.advanceTimersByTime(9_999);
    await client.options();
    await client.bio();

    expect(transport).toHaveBeenCalledTimes(1);
  });

  it('reads the page again after 10 seconds', async () => {
    const { client, transport } = clientAnswering(customizationPage);

    await client.bio();
    vi.advanceTimersByTime(10_000);
    await client.bio();

    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('reads the page again after a write, whether the write succeeded or not', async () => {
    for (const write of [
      () => envelope(200, 'ok', 'Done.'),
      () => envelope(422, 'select', 'Choose one of the options.'),
    ]) {
      const transport = vi.fn<Transport>(async ({ method }) =>
        wire(method === 'GET' ? customizationPage() : write()),
      );
      const client = new FakecrimeClient(transport);

      await client.bio();
      await client.send('PATCH', '/api/bio', { json: { layout: 'Split' } }).catch(() => undefined);
      await client.bio();

      expect(transport.mock.calls.map(([request]) => request.method)).toEqual([
        'GET',
        'PATCH',
        'GET',
      ]);
    }
  });

  it('keeps the page across a GET to the API', async () => {
    const transport = vi.fn<Transport>(async ({ path }) =>
      wire(path === '/api/session' ? envelope(200, 'ok', 'Done.') : customizationPage()),
    );
    const client = new FakecrimeClient(transport);

    await client.bio();
    await client.session();
    await client.bio();

    expect(transport).toHaveBeenCalledTimes(2);
  });
});

describe('error messages', () => {
  const failures: [string, () => Response | Promise<Response>][] = [
    ['API error', () => envelope(400, 'badRequest', 'Bad request.', { slug: 'Too long.' })],
    ['edge block', edgeBlock],
    ['edge challenge', edgeChallenge],
    ['login redirect', loginRedirect],
    ['unusable body', () => new Response('oops', { status: 500 })],
    ['failure in the transport', () => Promise.reject(new TypeError('unexpected'))],
    ['timeout', () => Promise.reject(new DOMException('timed out', 'TimeoutError'))],
  ];

  it.each(failures)('are those of a FakecrimeError: %s', async (_name, respond) => {
    const { client } = clientAnswering(respond);
    const error = await client.send('GET', '/api/session').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(FakecrimeError);
  });

  it('say how long the site was given when it did not answer', async () => {
    const { client } = clientAnswering(() =>
      Promise.reject(new DOMException('timed out', 'TimeoutError')),
    );

    await expect(client.send('GET', '/api/session')).rejects.toThrow(
      'fakecrime.bio did not answer within 15 seconds.',
    );
  });
});
