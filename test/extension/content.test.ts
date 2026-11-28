import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_MEGABYTES } from '../../src/files.js';
import { fetched, openPage } from './page.js';

const ok = () =>
  fetched('{"code":"ok","message":"Done.","data":null}', {
    url: 'https://fakecrime.bio/api/bio/profile',
    headers: { 'content-type': 'application/json' },
  });

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a request', () => {
  it('is fetched on the origin of the page, exactly as described', async () => {
    const fetch = vi.fn(async () => ok());
    const page = await openPage(fetch);

    await page.send({
      type: 'request',
      id: 'a1',
      method: 'PATCH',
      path: '/api/bio/profile',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{"location":"Attic"}',
    });

    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      new URL('https://fakecrime.bio/api/bio/profile'),
      {
        method: 'PATCH',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: '{"location":"Attic"}',
        credentials: 'same-origin',
      },
    );
  });

  it('is answered with the status, the final address, the text and three headers at most', async () => {
    const page = await openPage(async () =>
      fetched('<html>Just a moment...</html>', {
        status: 403,
        url: 'https://fakecrime.bio/bio/customization?_rsc',
        headers: {
          'content-type': 'text/html; charset=UTF-8',
          'cf-mitigated': 'challenge',
          'retry-after': '30',
          'x-powered-by': 'Next.js',
          server: 'edge',
        },
      }),
    );

    const answer = await page.send({
      type: 'request',
      id: 'b2',
      method: 'GET',
      path: '/bio/customization?_rsc',
      headers: { Accept: 'text/x-component', RSC: '1' },
    });

    expect(answer).toEqual({
      type: 'response',
      id: 'b2',
      status: 403,
      headers: {
        'content-type': 'text/html; charset=UTF-8',
        'cf-mitigated': 'challenge',
        'retry-after': '30',
      },
      url: 'https://fakecrime.bio/bio/customization?_rsc',
      text: '<html>Just a moment...</html>',
    });
  });

  it('reports the address a redirect led to', async () => {
    const page = await openPage(async () =>
      fetched('0:{}\n', { url: 'https://fakecrime.bio/login?redirect=%2Fbio%2Fcustomization' }),
    );

    const answer = await page.send({
      type: 'request',
      id: 'c3',
      method: 'GET',
      path: '/bio/customization?_rsc',
      headers: {},
    });

    expect(answer).toMatchObject({
      status: 200,
      headers: {},
      url: 'https://fakecrime.bio/login?redirect=%2Fbio%2Fcustomization',
    });
  });

  it('fails with a message for the user when the site cannot be reached', async () => {
    const page = await openPage(async () => {
      throw new TypeError('Failed to fetch');
    });

    const answer = await page.send({
      type: 'request',
      id: 'd4',
      method: 'GET',
      path: '/api/session',
      headers: {},
    });

    expect(answer).toEqual({
      type: 'error',
      id: 'd4',
      message:
        'The browser could not reach fakecrime.bio. Check the network, and check the page ' +
        'before repeating a change.',
    });
  });
});

describe('a ping', () => {
  it('is answered, which tells the worker that the script is in the page', async () => {
    const page = await openPage(vi.fn());

    await expect(page.send({ type: 'ping' })).resolves.toBe(true);
  });
});

describe('an upload', () => {
  const audio = Uint8Array.from({ length: 700 }, (_, index) => index % 251);
  const cover = Uint8Array.from({ length: 90 }, (_, index) => 255 - index);
  const song = {
    type: 'request',
    id: 'u1',
    method: 'POST',
    path: '/api/bio/music',
    headers: { Accept: 'application/json' },
    form: [
      { name: 'name', value: 'Mondlicht, 月光' },
      { name: 'audio', filename: 'track.mp3', type: 'audio/mpeg', size: audio.length },
      { name: 'cover', filename: 'cover.png', type: 'image/png', size: cover.length },
    ],
  };

  it('is assembled from chunks that do not line up with its files, then fetched', async () => {
    const fetch = vi.fn(async () => ok());
    const page = await openPage(fetch);
    const bytes = Uint8Array.from([...audio, ...cover]);

    const answered = page.send(song);
    for (const [start, end] of [
      [0, 300],
      [300, 750],
    ]) {
      await expect(
        page.send({ type: 'chunk', id: 'u1', data: base64(bytes.slice(start, end)) }),
      ).resolves.toBe(true);
      expect(fetch).not.toHaveBeenCalled();
    }
    await page.send({ type: 'chunk', id: 'u1', data: base64(bytes.slice(750)) });

    await expect(answered).resolves.toMatchObject({ type: 'response', id: 'u1', status: 200 });
    const [url, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    const form = init.body as FormData;
    const [sentAudio, sentCover] = [form.get('audio') as File, form.get('cover') as File];

    expect(url.href).toBe('https://fakecrime.bio/api/bio/music');
    expect(init).toMatchObject({ method: 'POST', headers: { Accept: 'application/json' } });
    expect([...form.keys()]).toEqual(['name', 'audio', 'cover']);
    expect(form.get('name')).toBe('Mondlicht, 月光');
    expect([sentAudio.name, sentAudio.type]).toEqual(['track.mp3', 'audio/mpeg']);
    expect([sentCover.name, sentCover.type]).toEqual(['cover.png', 'image/png']);
    expect(new Uint8Array(await sentAudio.arrayBuffer())).toEqual(audio);
    expect(new Uint8Array(await sentCover.arrayBuffer())).toEqual(cover);
  });

  it('is fetched at once when its form holds no file', async () => {
    const fetch = vi.fn(async () => ok());
    const page = await openPage(fetch);

    await page.send({
      type: 'request',
      id: 'u2',
      method: 'POST',
      path: '/api/bio/links',
      headers: {},
      form: [
        { name: 'type', value: 'URL' },
        { name: 'url', value: 'https://github.example/moth' },
      ],
    });

    const [, init] = fetch.mock.calls[0] as unknown as [URL, RequestInit];
    expect([...(init.body as FormData)]).toEqual([
      ['type', 'URL'],
      ['url', 'https://github.example/moth'],
    ]);
  });

  it('keeps the chunks of two uploads apart', async () => {
    const fetch = vi.fn(async () => ok());
    const page = await openPage(fetch);
    const file = (id: string) => ({
      ...song,
      id,
      form: [{ name: 'file', filename: `${id}.png`, type: 'image/png', size: 4 }],
    });

    const answers = [page.send(file('one')), page.send(file('two'))];
    await page.send({ type: 'chunk', id: 'two', data: base64(Uint8Array.from([5, 6])) });
    await page.send({ type: 'chunk', id: 'one', data: base64(Uint8Array.from([1, 2, 3, 4])) });
    await page.send({ type: 'chunk', id: 'two', data: base64(Uint8Array.from([7, 8])) });
    await Promise.all(answers);

    const sent = await Promise.all(
      fetch.mock.calls.map(async (call) => {
        const [, init] = call as unknown as [URL, RequestInit];
        const part = (init.body as FormData).get('file') as File;
        return [part.name, [...new Uint8Array(await part.arrayBuffer())]];
      }),
    );
    expect(sent).toEqual([
      ['one.png', [1, 2, 3, 4]],
      ['two.png', [5, 6, 7, 8]],
    ]);
  });

  it('ignores a chunk that belongs to no upload', async () => {
    const fetch = vi.fn();
    const page = await openPage(fetch);

    await expect(page.send({ type: 'chunk', id: 'gone', data: 'YWJj' })).resolves.toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('takes a file of the size the server allows and refuses a larger one', async () => {
    const fetch = vi.fn(async () => ok());
    const page = await openPage(fetch);
    const limit = MAX_MEGABYTES * 1024 * 1024;
    const sized = (id: string, size: number) => ({
      ...song,
      id,
      form: [{ name: 'file', filename: 'clip.mp4', type: 'video/mp4', size }],
    });

    await expect(page.send(sized('big', limit + 1))).resolves.toEqual({
      type: 'error',
      id: 'big',
      message: 'A file is larger than 100 MB, the limit for an upload.',
    });

    const waiting = vi.fn();
    void page.send(sized('fits', limit)).then(waiting);
    await page.send({ type: 'chunk', id: 'fits', data: 'YWJj' });
    expect(waiting).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });
});
