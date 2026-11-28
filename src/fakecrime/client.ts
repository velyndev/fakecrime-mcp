import {
  ApiError,
  EdgeBlockedError,
  FakecrimeError,
  LayoutError,
  NotLoggedInError,
  UnavailableError,
} from './errors.js';
import { findProp, redirectTargets } from './flight.js';
import { BIO_PAGE_TTL_MS } from './pacing.js';
import { isEdgeRefusal, type Transport, type WireResponse } from './transport.js';
import type { Bio, Session } from './types.js';

const SITE = 'https://fakecrime.bio';
const BIO_PAGE = '/bio/customization';
const REQUEST_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 120_000;

export type RequestBody = { json: unknown } | { form: FormData };

interface Envelope {
  code: string;
  message: string;
  data: unknown;
}

export class FakecrimeClient {
  constructor(private readonly transport: Transport) {}

  // Several tools read the bio page in a row, so the last payload is kept for a short while.
  private bioPage?: { payload: string; readAt: number };

  /** The account the browser is signed in as, or null when it is signed out. */
  session(): Promise<Session | null> {
    return this.send<Session | null>('GET', '/api/session');
  }

  /** Fetches a dashboard page as a flight payload. Read values from it with `findProp`. */
  async page(path: string): Promise<string> {
    const { status, text } = await this.request('GET', path, 'page');
    if (!isSuccess(status)) {
      throw new UnavailableError(`fakecrime.bio answered HTTP ${status} for ${path}.`);
    }
    // A signed-out browser can still get the page: its layout, and a redirect to the login where
    // the content would be.
    if (redirectTargets(text).some(leadsToLogin)) throw new NotLoggedInError();
    return text;
  }

  async bio(): Promise<Bio> {
    const bio = findProp(await this.bioPayload(), 'defaults', isBio);
    if (!bio) throw new LayoutError(BIO_PAGE, 'defaults');
    return bio;
  }

  /**
   * The choice lists the page carries, under the site's own camelCase names. The site maps each
   * value to a display label, and only the values are kept because they are what it takes back.
   */
  async options(): Promise<Record<string, string[]>> {
    const lists = findProp(await this.bioPayload(), 'options', isOptions);
    if (!lists) throw new LayoutError(BIO_PAGE, 'options');
    return Object.fromEntries(
      Object.entries(lists).map(([name, labelsByValue]) => [name, Object.keys(labelsByValue)]),
    );
  }

  private async bioPayload(): Promise<string> {
    const kept = this.bioPage;
    if (kept && Date.now() - kept.readAt < BIO_PAGE_TTL_MS) return kept.payload;
    const payload = await this.page(BIO_PAGE);
    this.bioPage = { payload, readAt: Date.now() };
    return payload;
  }

  /**
   * Calls an `/api` route and returns the `data` of its response envelope.
   *
   * Nothing here retries. Most routes write, and a request that failed or timed out may still have
   * been applied, so sending it again could add a second link or upload a file twice.
   */
  async send<T = unknown>(method: string, path: string, body?: RequestBody): Promise<T> {
    const { status, text } = await this.request(method, path, 'api', body);
    const envelope = parseEnvelope(text);
    if (!envelope) {
      throw new UnavailableError(
        `fakecrime.bio answered HTTP ${status} for ${path} without its usual JSON body.`,
      );
    }
    if (!isSuccess(status)) {
      throw new ApiError(status, envelope.code, envelope.message);
    }
    return envelope.data as T;
  }

  private async request(method: string, path: string, kind: 'api' | 'page', body?: RequestBody) {
    const timeoutMs = body && 'form' in body ? UPLOAD_TIMEOUT_MS : REQUEST_TIMEOUT_MS;

    let response: WireResponse;
    try {
      response = await this.transport({
        method,
        // Asked without `_rsc`, a page answers a flight request with a redirect to this address.
        path: path + (kind === 'page' ? '?_rsc' : ''),
        headers: headersFor(kind, body),
        body: body && ('json' in body ? JSON.stringify(body.json) : body.form),
        timeoutMs,
      });
    } catch (error) {
      throw error instanceof FakecrimeError ? error : unavailable(error, timeoutMs);
    } finally {
      // A write makes the kept bio page stale, also when it fails: it may still have gone through.
      if (method !== 'GET') this.bioPage = undefined;
    }

    if (isEdgeRefusal(response)) {
      throw new EdgeBlockedError(path, response.headers['cf-mitigated'] === 'challenge');
    }
    // The browser follows redirects, and a signed-out one ends up on the login page.
    if (leadsToLogin(response.url)) throw new NotLoggedInError();
    return response;
  }
}

// These are all the headers a request names. The browser adds its own, and it sets the type of a
// form itself because that type carries the multipart boundary.
function headersFor(kind: 'api' | 'page', body?: RequestBody): Record<string, string> {
  if (kind === 'page') return { Accept: 'text/x-component', RSC: '1' };
  const headers = { Accept: 'application/json' };
  return body && 'json' in body ? { ...headers, 'Content-Type': 'application/json' } : headers;
}

function isSuccess(status: number): boolean {
  return status >= 200 && status < 300;
}

function leadsToLogin(target: string): boolean {
  return new URL(target, SITE).pathname.startsWith('/login');
}

function parseEnvelope(text: string): Envelope | undefined {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(body)) return undefined;
  const { code, message, data } = body;
  if (typeof code !== 'string' || typeof message !== 'string') return undefined;
  return { code, message, data };
}

function unavailable(error: unknown, timeoutMs: number): UnavailableError {
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new UnavailableError(
      `fakecrime.bio did not answer within ${timeoutMs / 1000} seconds. ` +
        'A change may still have gone through, so check the page before sending it again.',
    );
  }
  return new UnavailableError(
    'The request to fakecrime.bio failed before an answer arrived. A change may still have gone ' +
      'through, so check the page before sending it again.',
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isBio(value: unknown): value is Bio {
  return isRecord(value) && typeof value.id === 'number' && typeof value.slug === 'string';
}

function isOptions(value: unknown): value is Record<string, Record<string, string>> {
  return isRecord(value) && 'layout' in value;
}
