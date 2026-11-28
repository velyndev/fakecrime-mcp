import { lookup } from 'node:dns/promises';
import { openAsBlob } from 'node:fs';
import { stat } from 'node:fs/promises';
import { BlockList, isIP, isIPv6 } from 'node:net';
import { basename, extname } from 'node:path';
import { USER_AGENT } from './version.js';

export type FileKind = 'image' | 'imageOrVideo' | 'audio' | 'font' | 'cursor' | 'badgeIcon';

export interface Upload {
  blob: Blob;
  name: string;
}

export interface Network {
  fetch: typeof fetch;
  lookup: (hostname: string) => Promise<{ address: string }[]>;
}

const IMAGES = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'ico'];

// A file is opened or downloaded only when its extension is on the list of the slot it is meant
// for. This is what keeps a model that has read hostile text from sending ~/.ssh/id_rsa as an
// avatar.
const EXTENSIONS: Record<FileKind, readonly string[]> = {
  image: IMAGES,
  imageOrVideo: [...IMAGES, 'mp4', 'webm', 'mov'],
  audio: ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'],
  font: ['ttf', 'otf', 'woff', 'woff2'],
  cursor: ['png', 'gif', 'cur'],
  badgeIcon: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
};

const MIME_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  cur: 'image/x-icon',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  aac: 'audio/aac',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
};

const MEGABYTE = 1024 * 1024;
// The browser extension refuses a larger file as well, so the two limits have to agree.
export const MAX_MEGABYTES = 100;
const SMALLER_LIMITS: Partial<Record<FileKind, number>> = { cursor: 1, badgeIcon: 2 };

const MAX_REDIRECTS = 3;
const DOWNLOAD_TIMEOUT_MS = 60_000;

// Loopback, private, carrier NAT, link-local, unique-local and unspecified addresses. BlockList
// also matches an IPv4 range when the address arrives IPv4-mapped, as in ::ffff:10.0.0.1.
const NON_PUBLIC = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, isIPv6(network) ? 'ipv6' : 'ipv4');
}

/** Tells the model what a `source` argument may be, which depends on where the server runs. */
export function describeSource(allowLocalFiles: boolean): string {
  return allowLocalFiles
    ? 'Either an http(s) URL or the absolute path of a file on this computer.'
    : 'An http(s) URL. Local file paths are not accepted.';
}

/**
 * Turns the `source` argument of an upload tool into a file part: a blob and its file name.
 * `source` is an http(s) URL, or a local path where `allowLocalFiles` permits one.
 */
export async function loadFile(
  source: string,
  kind: FileKind,
  allowLocalFiles: boolean,
  network: Network = { fetch, lookup: (hostname) => lookup(hostname, { all: true }) },
): Promise<Upload> {
  // Anything with a scheme goes to the downloader, which takes http(s) only. Testing for "://"
  // keeps a Windows path such as C:\pictures\a.png from being read as a URL with the scheme "c".
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) return download(source, kind, network);
  if (!allowLocalFiles) {
    throw new Error(
      'This server cannot read files from a local path. Put the file online and pass its ' +
        'http(s) URL instead.',
    );
  }
  return readLocal(source, kind);
}

async function readLocal(path: string, kind: FileKind): Promise<Upload> {
  const name = basename(path);
  const extension = acceptedExtension(name, kind);
  // Opening \\server\share makes Windows sign in to that server, which hands it the user's
  // password hash.
  if (/^[\\/]{2}/.test(path)) {
    throw new Error(
      'Network paths are not read. Copy the file to this computer first, or pass an http(s) URL.',
    );
  }

  const info = await stat(path).catch(() => undefined);
  if (!info?.isFile()) {
    throw new Error(`No file was found at ${path}. Pass the absolute path of an existing file.`);
  }
  if (info.size > megabyteLimit(kind) * MEGABYTE) throw tooLarge(kind);
  return { blob: await openAsBlob(path, { type: MIME_TYPES[extension] }), name };
}

async function download(source: string, kind: FileKind, network: Network): Promise<Upload> {
  const url = httpUrl(source);
  const pathName = url.pathname.slice(url.pathname.lastIndexOf('/') + 1);
  const pathExtension = extname(pathName) ? acceptedExtension(pathName, kind) : undefined;

  const response = await fetchPublic(url, network, AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS));
  if (!response.ok) {
    throw new Error(
      `The link answered HTTP ${response.status} instead of a file. ` +
        'Check that it is a direct, public link.',
    );
  }
  const extension = pathExtension ?? extensionOfContent(response, kind);
  const name = pathExtension ? pathName : `${pathName || 'file'}.${extension}`;
  const chunks = await readBody(response, kind);
  return { blob: new Blob(chunks, { type: MIME_TYPES[extension] }), name };
}

async function fetchPublic(start: URL, network: Network, signal: AbortSignal): Promise<Response> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await requirePublicHost(url, network.lookup);
    let response: Response;
    try {
      response = await network.fetch(url, {
        headers: { 'User-Agent': USER_AGENT },
        redirect: 'manual',
        signal,
      });
    } catch (error) {
      throw downloadFailure(error);
    }
    const location = response.headers.get('location');
    if (response.status < 300 || response.status >= 400 || !location) return response;
    url = httpUrl(location, url);
  }
  throw new Error(
    `The link redirects more than ${MAX_REDIRECTS} times. Pass the final address of the file.`,
  );
}

// The address is checked here, and fetch resolves the name again when it connects. A DNS server
// that changes its answer between the two lookups gets past this check.
async function requirePublicHost(url: URL, resolve: Network['lookup']): Promise<void> {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addresses = isIP(host)
    ? [host]
    : (await resolve(host).catch(() => [])).map(({ address }) => address);

  if (addresses.length === 0) {
    throw new Error('The host of the link could not be found. Check the address.');
  }
  if (addresses.some((address) => NON_PUBLIC.check(address, isIPv6(address) ? 'ipv6' : 'ipv4'))) {
    throw new Error(
      'The link leads to a local or private network address, and files are only downloaded ' +
        'from public ones. Pass a publicly reachable link.',
    );
  }
}

async function readBody(response: Response, kind: FileKind): Promise<Uint8Array[]> {
  const limit = megabyteLimit(kind) * MEGABYTE;
  if (Number(response.headers.get('content-length')) > limit) throw tooLarge(kind);

  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for await (const chunk of response.body ?? []) {
      size += chunk.byteLength;
      // Leaving the loop cancels the stream, so the rest is never downloaded.
      if (size > limit) break;
      chunks.push(chunk);
    }
  } catch (error) {
    throw downloadFailure(error);
  }
  if (size > limit) throw tooLarge(kind);
  return chunks;
}

function httpUrl(value: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(value, base);
  } catch {
    throw new Error('The link is not a valid address. Pass a full http(s) URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Only http and https links can be downloaded. Pass an http(s) URL.');
  }
  return url;
}

function acceptedExtension(name: string, kind: FileKind): string {
  const extension = extname(name).slice(1).toLowerCase();
  if (!EXTENSIONS[kind].includes(extension)) {
    throw new Error(`"${name}" was refused: ${acceptedTypes(kind)}`);
  }
  return extension;
}

function extensionOfContent(response: Response, kind: FileKind): string {
  const type = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  const extension = EXTENSIONS[kind].find((candidate) => MIME_TYPES[candidate] === type);
  if (!extension) {
    throw new Error(
      'The link has no file extension and its server does not name a usable content type: ' +
        acceptedTypes(kind),
    );
  }
  return extension;
}

function acceptedTypes(kind: FileKind): string {
  const types = EXTENSIONS[kind].join(', ');
  return `this upload takes ${types} files. Pass a file of one of these types.`;
}

function megabyteLimit(kind: FileKind): number {
  return SMALLER_LIMITS[kind] ?? MAX_MEGABYTES;
}

function tooLarge(kind: FileKind): Error {
  return new Error(
    `The file is larger than ${megabyteLimit(kind)} MB, the limit for this upload. ` +
      'Pass a smaller file.',
  );
}

function downloadFailure(error: unknown): Error {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new Error(
      `The download did not finish within ${DOWNLOAD_TIMEOUT_MS / 1000} seconds. ` +
        'Try a smaller file or a faster host.',
    );
  }
  return new Error(
    'The download failed: the server could not be reached or closed the connection. ' +
      'Check the link and try again.',
  );
}
