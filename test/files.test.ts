import { mkdir, truncate, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { describeSource, loadFile, type FileKind, type Network } from '../src/files.js';
import { VERSION } from '../src/version.js';
import { tempFiles } from './fixtures.js';

const MEGABYTE = 1024 * 1024;
const PUBLIC_ADDRESS = '203.0.113.10';

const at = tempFiles(['avatar.png', 'LOUD.GIF', 'clip.mp4', 'song.mp3', 'type.woff2', 'arrow.cur']);

beforeAll(async () => {
  await mkdir(at('folder.png'));
});

/** A network whose hosts resolve to a public address unless `addresses` says otherwise. */
function fakeNetwork(
  respond: (url: URL) => Response | Promise<Response>,
  addresses: Record<string, string[]> = {},
) {
  return {
    fetch: vi.fn<typeof fetch>(async (url) => respond(new URL(String(url)))),
    lookup: vi.fn<Network['lookup']>(async (hostname) =>
      (addresses[hostname] ?? [PUBLIC_ADDRESS]).map((address) => ({ address })),
    ),
  };
}

function file(text: string, contentType?: string): Response {
  return new Response(text, { headers: contentType ? { 'content-type': contentType } : {} });
}

function redirect(location: string): Response {
  return new Response(null, { status: 302, headers: { location } });
}

/** A body that never ends and counts how much of it was asked for. */
function endlessBody(chunkBytes: number) {
  const state = { pulls: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.pulls++;
        controller.enqueue(new Uint8Array(chunkBytes));
      },
      cancel() {
        state.cancelled = true;
      },
    },
    { highWaterMark: 0 },
  );
  return { body, state };
}

describe('describeSource', () => {
  it('offers local paths only where the server may read them', () => {
    expect(describeSource(true)).toContain('absolute path');
    expect(describeSource(false)).toBe('An http(s) URL. Local file paths are not accepted.');
  });
});

describe('local files', () => {
  it('returns the file as a typed blob with its name', async () => {
    const { blob, name } = await loadFile(at('avatar.png'), 'image', true);

    expect(name).toBe('avatar.png');
    expect(blob.type).toBe('image/png');
    expect(await blob.text()).toBe('bytes of avatar.png');
  });

  it('matches extensions without regard to case', async () => {
    await expect(loadFile(at('LOUD.GIF'), 'image', true)).resolves.toMatchObject({
      name: 'LOUD.GIF',
    });
  });

  it('refuses a path when local files are not allowed', async () => {
    await expect(loadFile(at('avatar.png'), 'image', false)).rejects.toThrow(
      'This server cannot read files from a local path. Put the file online and pass its http(s) URL instead.',
    );
  });

  const allowlist: [FileKind, string[], string[]][] = [
    ['image', ['avatar.png', 'LOUD.GIF'], ['clip.mp4', 'song.mp3', 'type.woff2', 'arrow.cur']],
    ['imageOrVideo', ['avatar.png', 'clip.mp4'], ['song.mp3', 'type.woff2', 'arrow.cur']],
    ['audio', ['song.mp3'], ['avatar.png', 'clip.mp4', 'type.woff2']],
    ['font', ['type.woff2'], ['avatar.png', 'song.mp3', 'font.zip']],
    ['cursor', ['arrow.cur', 'avatar.png', 'LOUD.GIF'], ['photo.jpg', 'clip.mp4', 'pointer.ico']],
    ['badgeIcon', ['avatar.png', 'LOUD.GIF'], ['icon.svg', 'pointer.ico', 'clip.mp4', 'arrow.cur']],
  ];

  it.each(allowlist)('takes only the extensions of kind %s', async (kind, accepted, refused) => {
    for (const name of accepted) {
      await expect(loadFile(at(name), kind, true)).resolves.toMatchObject({ name });
    }
    for (const name of refused) {
      await expect(loadFile(at(name), kind, true)).rejects.toThrow(`"${name}" was refused`);
    }
  });

  it.each(['id_rsa', '.env', 'passwords.txt', 'avatar.png.bak', 'avatar.png.'])(
    'refuses %s for every kind before looking for the file',
    async (name) => {
      for (const kind of [
        'image',
        'imageOrVideo',
        'audio',
        'font',
        'cursor',
        'badgeIcon',
      ] as const) {
        await expect(loadFile(at(join('missing', name)), kind, true)).rejects.toThrow(
          `"${name}" was refused`,
        );
      }
    },
  );

  it('names the accepted types in the refusal', async () => {
    await expect(loadFile(at('id_rsa'), 'cursor', true)).rejects.toThrow(
      '"id_rsa" was refused: this upload takes png, gif, cur files. Pass a file of one of these types.',
    );
  });

  it('refuses a path with no file behind it', async () => {
    await expect(loadFile(at('nothing.png'), 'image', true)).rejects.toThrow(
      /^No file was found at .*nothing\.png\. Pass the absolute path of an existing file\.$/,
    );
  });

  it('refuses a directory', async () => {
    await expect(loadFile(at('folder.png'), 'image', true)).rejects.toThrow('No file was found');
  });

  it('refuses a network path without opening it', async () => {
    for (const path of ['\\\\fileserver\\share\\avatar.png', '//fileserver/share/avatar.png']) {
      await expect(loadFile(path, 'image', true)).rejects.toThrow('Network paths are not read');
    }
  });

  it('holds a cursor to 1 MB', async () => {
    await writeFile(at('exact.cur'), new Uint8Array(MEGABYTE));
    await writeFile(at('big.cur'), new Uint8Array(MEGABYTE + 1));

    await expect(loadFile(at('exact.cur'), 'cursor', true)).resolves.toMatchObject({
      name: 'exact.cur',
    });
    await expect(loadFile(at('big.cur'), 'cursor', true)).rejects.toThrow(
      'The file is larger than 1 MB, the limit for this upload. Pass a smaller file.',
    );
  });

  it('holds a badge icon to 2 MB', async () => {
    await writeFile(at('exact.webp'), new Uint8Array(2 * MEGABYTE));
    await writeFile(at('big.jpeg'), new Uint8Array(2 * MEGABYTE + 1));

    await expect(loadFile(at('exact.webp'), 'badgeIcon', true)).resolves.toMatchObject({
      name: 'exact.webp',
    });
    await expect(loadFile(at('big.jpeg'), 'badgeIcon', true)).rejects.toThrow(
      'The file is larger than 2 MB, the limit for this upload. Pass a smaller file.',
    );
  });

  it('holds every other kind to 100 MB', async () => {
    await writeFile(at('huge.mp4'), '');
    await truncate(at('huge.mp4'), 100 * MEGABYTE + 1);

    await expect(loadFile(at('huge.mp4'), 'imageOrVideo', true)).rejects.toThrow(
      'larger than 100 MB',
    );
  });
});

describe('downloads', () => {
  it('fetches the file and names it after the URL path', async () => {
    const network = fakeNetwork(() => file('png bytes', 'application/octet-stream'));
    const { blob, name } = await loadFile(
      'https://cdn.example/media/avatar.png?size=512',
      'image',
      false,
      network,
    );

    expect(name).toBe('avatar.png');
    expect(blob.type).toBe('image/png');
    expect(await blob.text()).toBe('png bytes');
    expect(network.lookup).toHaveBeenCalledWith('cdn.example');
  });

  it('identifies itself and does not let fetch follow redirects', async () => {
    const network = fakeNetwork(() => file('png bytes'));
    await loadFile('https://cdn.example/avatar.png', 'image', false, network);

    const [url, init] = network.fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe('https://cdn.example/avatar.png');
    expect(new Headers(init?.headers).get('user-agent')).toBe(`fakecrime-mcp/${VERSION}`);
    expect(init?.redirect).toBe('manual');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    'ftp://cdn.example/avatar.png',
    'file:///C:/Users/moth/avatar.png',
    'smb://fileserver/share/avatar.png',
  ])('refuses the scheme of %s, even where local files are allowed', async (source) => {
    const network = fakeNetwork(() => file('png bytes'));

    await expect(loadFile(source, 'image', true, network)).rejects.toThrow(
      'Only http and https links can be downloaded. Pass an http(s) URL.',
    );
    expect(network.lookup).not.toHaveBeenCalled();
    expect(network.fetch).not.toHaveBeenCalled();
  });

  it('refuses a link that is not a valid address', async () => {
    const network = fakeNetwork(() => file('png bytes'));

    await expect(loadFile('https://', 'image', false, network)).rejects.toThrow(
      'The link is not a valid address',
    );
    expect(network.fetch).not.toHaveBeenCalled();
  });

  it('refuses an extension outside the list without a request', async () => {
    const network = fakeNetwork(() => file('MZ', 'image/png'));

    await expect(
      loadFile('https://cdn.example/setup.exe', 'image', false, network),
    ).rejects.toThrow('"setup.exe" was refused');
    await expect(
      loadFile('https://cdn.example/avatar.png', 'audio', false, network),
    ).rejects.toThrow('"avatar.png" was refused');
    expect(network.lookup).not.toHaveBeenCalled();
    expect(network.fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['https://cdn.example/media/4182', 'image/webp', 'image', '4182.webp'],
    ['https://cdn.example/media/4182', 'IMAGE/JPEG; charset=binary', 'image', '4182.jpg'],
    ['https://cdn.example/', 'video/mp4', 'imageOrVideo', 'file.mp4'],
    ['https://cdn.example/track', 'audio/mpeg', 'audio', 'track.mp3'],
    ['https://cdn.example/face', 'font/woff2', 'font', 'face.woff2'],
    ['https://cdn.example/pointer', 'image/x-icon', 'cursor', 'pointer.cur'],
    ['https://cdn.example/pointer', 'image/x-icon', 'image', 'pointer.ico'],
  ] as const)('names %s served as %s for kind %s', async (source, contentType, kind, expected) => {
    const network = fakeNetwork(() => file('bytes', contentType));
    const { blob, name } = await loadFile(source, kind, false, network);

    expect(name).toBe(expected);
    expect(await blob.text()).toBe('bytes');
  });

  it.each([
    ['text/html; charset=utf-8', 'image'],
    ['audio/mpeg', 'image'],
    ['image/png', 'font'],
    [undefined, 'image'],
  ] as const)(
    'refuses a link without extension served as %s for kind %s',
    async (contentType, kind) => {
      const network = fakeNetwork(() => file('bytes', contentType));

      await expect(
        loadFile('https://cdn.example/media/4182', kind, false, network),
      ).rejects.toThrow(
        'The link has no file extension and its server does not name a usable content type',
      );
    },
  );

  it('reports the status when the link does not answer with the file', async () => {
    const network = fakeNetwork(() => new Response('Not found', { status: 404 }));

    await expect(
      loadFile('https://cdn.example/avatar.png', 'image', false, network),
    ).rejects.toThrow('The link answered HTTP 404 instead of a file');
  });

  it('reports a failed connection without the cause', async () => {
    const network = fakeNetwork(() => Promise.reject(new TypeError('fetch failed')));

    await expect(
      loadFile('https://cdn.example/avatar.png', 'image', false, network),
    ).rejects.toThrow(/^The download failed: /);
  });

  it('reports a timeout', async () => {
    const network = fakeNetwork(() =>
      Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')),
    );

    await expect(
      loadFile('https://cdn.example/avatar.png', 'image', false, network),
    ).rejects.toThrow('The download did not finish within 60 seconds');
  });

  it('reports a connection that breaks during the download', async () => {
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.error(new TypeError('terminated'));
      },
    });
    const network = fakeNetwork(() => new Response(body));

    await expect(
      loadFile('https://cdn.example/avatar.png', 'image', false, network),
    ).rejects.toThrow(/^The download failed: /);
  });
});

describe('download size', () => {
  it('stops reading once the limit is passed', async () => {
    const { body, state } = endlessBody(MEGABYTE / 4);
    const network = fakeNetwork(() => new Response(body));

    await expect(
      loadFile('https://cdn.example/arrow.cur', 'cursor', false, network),
    ).rejects.toThrow('The file is larger than 1 MB, the limit for this upload.');
    expect(state.cancelled).toBe(true);
    expect(state.pulls).toBeLessThanOrEqual(6);
  });

  it('accepts a download of exactly the limit', async () => {
    const network = fakeNetwork(() => new Response(new Uint8Array(MEGABYTE)));
    const { blob } = await loadFile('https://cdn.example/arrow.cur', 'cursor', false, network);

    expect(blob.size).toBe(MEGABYTE);
  });

  it('refuses a declared length above the limit without reading the body', async () => {
    const { body, state } = endlessBody(1024);
    const network = fakeNetwork(
      () => new Response(body, { headers: { 'content-length': String(100 * MEGABYTE + 1) } }),
    );

    await expect(
      loadFile('https://cdn.example/clip.mp4', 'imageOrVideo', false, network),
    ).rejects.toThrow('larger than 100 MB');
    expect(state.pulls).toBe(0);
  });
});

describe('addresses', () => {
  const blocked = [
    '127.0.0.1',
    '127.8.9.10',
    '10.1.2.3',
    '172.16.0.9',
    '172.31.255.254',
    '192.168.1.1',
    '169.254.169.254',
    '100.64.0.1',
    '0.0.0.0',
    '::1',
    '::',
    'fc00::1',
    'fd12:3456:789a::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '::ffff:10.0.0.1',
    '::ffff:c0a8:101',
  ];

  it.each(blocked)('refuses the address %s written into the link', async (address) => {
    const host = address.includes(':') ? `[${address}]` : address;
    const network = fakeNetwork(() => file('png bytes'));

    await expect(loadFile(`http://${host}/avatar.png`, 'image', false, network)).rejects.toThrow(
      'The link leads to a local or private network address',
    );
    expect(network.lookup).not.toHaveBeenCalled();
    expect(network.fetch).not.toHaveBeenCalled();
  });

  it.each(['http://2130706433/a.png', 'http://0x7f.1/a.png', 'http://127.1/a.png'])(
    'refuses the loopback address spelled as %s',
    async (source) => {
      const network = fakeNetwork(() => file('png bytes'));

      await expect(loadFile(source, 'image', false, network)).rejects.toThrow(
        'local or private network address',
      );
      expect(network.fetch).not.toHaveBeenCalled();
    },
  );

  it.each(blocked)('refuses a host that resolves to %s', async (address) => {
    const network = fakeNetwork(() => file('png bytes'), { 'intranet.example': [address] });

    await expect(
      loadFile('https://intranet.example/avatar.png', 'image', false, network),
    ).rejects.toThrow('The link leads to a local or private network address');
    expect(network.lookup).toHaveBeenCalledWith('intranet.example');
    expect(network.fetch).not.toHaveBeenCalled();
  });

  it('refuses a host when any of its addresses is private', async () => {
    const network = fakeNetwork(() => file('png bytes'), {
      'mixed.example': [PUBLIC_ADDRESS, '10.0.0.5'],
    });

    await expect(
      loadFile('https://mixed.example/avatar.png', 'image', false, network),
    ).rejects.toThrow('local or private network address');
    expect(network.fetch).not.toHaveBeenCalled();
  });

  it.each(['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '::ffff:8.8.8.8'])(
    'downloads from the public address %s',
    async (address) => {
      const network = fakeNetwork(() => file('png bytes'), { 'cdn.example': [address] });

      await expect(
        loadFile('https://cdn.example/avatar.png', 'image', false, network),
      ).resolves.toMatchObject({ name: 'avatar.png' });
    },
  );

  it('checks a host with the system resolver when no other is given', async () => {
    await expect(loadFile('http://localhost:9/avatar.png', 'image', false)).rejects.toThrow(
      'local or private network address',
    );
  });

  it('refuses a host that cannot be resolved', async () => {
    const network = fakeNetwork(() => file('png bytes'));
    network.lookup.mockRejectedValue(new Error('getaddrinfo ENOTFOUND nowhere.example'));

    await expect(
      loadFile('https://nowhere.example/avatar.png', 'image', false, network),
    ).rejects.toThrow('The host of the link could not be found. Check the address.');
    expect(network.fetch).not.toHaveBeenCalled();
  });
});

describe('redirects', () => {
  /** Answers each URL with a redirect to the next one in `chain`, and the last with the file. */
  function chained(chain: string[], addresses: Record<string, string[]> = {}) {
    return fakeNetwork((url) => {
      const next = chain[chain.indexOf(url.href) + 1];
      return next ? redirect(next) : file('png bytes', 'image/png');
    }, addresses);
  }

  it('follows three redirects and checks the host of every hop', async () => {
    const chain = [
      'https://short.example/a.png',
      'https://one.example/b',
      'https://two.example/c',
      'https://cdn.example/final',
    ];
    const network = chained(chain);
    const { blob, name } = await loadFile(chain[0] ?? '', 'image', false, network);

    expect(name).toBe('a.png');
    expect(await blob.text()).toBe('png bytes');
    expect(network.fetch.mock.calls.map(([url]) => String(url))).toEqual(chain);
    expect(network.lookup.mock.calls.map(([hostname]) => hostname)).toEqual([
      'short.example',
      'one.example',
      'two.example',
      'cdn.example',
    ]);
  });

  it('gives up after the third redirect', async () => {
    const chain = ['a', 'b', 'c', 'd', 'e'].map((name) => `https://${name}.example/a.png`);
    const network = chained(chain);

    await expect(loadFile(chain[0] ?? '', 'image', false, network)).rejects.toThrow(
      'The link redirects more than 3 times. Pass the final address of the file.',
    );
    expect(network.fetch).toHaveBeenCalledTimes(4);
  });

  it('resolves a relative redirect against the current address', async () => {
    const network = chained(['https://cdn.example/old/a.png', 'https://cdn.example/new/a.png']);
    network.fetch.mockImplementationOnce(async () => redirect('../new/a.png'));
    await loadFile('https://cdn.example/old/a.png', 'image', false, network);

    expect(network.fetch.mock.calls.map(([url]) => String(url))).toEqual([
      'https://cdn.example/old/a.png',
      'https://cdn.example/new/a.png',
    ]);
  });

  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'http://127.0.0.1:8080/admin',
    'http://[::1]/a.png',
    'http://[::ffff:10.0.0.1]/a.png',
  ])('refuses a redirect to the private address %s', async (target) => {
    const network = chained(['https://short.example/a.png', target]);

    await expect(loadFile('https://short.example/a.png', 'image', false, network)).rejects.toThrow(
      'The link leads to a local or private network address',
    );
    expect(network.fetch).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect to a host that resolves to a private address', async () => {
    const network = chained(['https://short.example/a.png', 'https://intranet.example/a.png'], {
      'intranet.example': ['192.168.0.10'],
    });

    await expect(loadFile('https://short.example/a.png', 'image', false, network)).rejects.toThrow(
      'local or private network address',
    );
    expect(network.fetch).toHaveBeenCalledTimes(1);
  });

  it('refuses a redirect to another scheme', async () => {
    const network = chained(['https://short.example/a.png', 'file:///etc/passwd']);

    await expect(loadFile('https://short.example/a.png', 'image', false, network)).rejects.toThrow(
      'Only http and https links can be downloaded',
    );
    expect(network.fetch).toHaveBeenCalledTimes(1);
  });
});
