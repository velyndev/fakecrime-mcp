import { PacingError } from './errors.js';
import { isEdgeRefusal, type Transport, type WireRequest, type WireResponse } from './transport.js';

const BURST = 5;
const REFILL_MS = 2_000;
const MAX_WAIT_MS = 30_000;
const DEFAULT_RETRY_AFTER_MS = 30_000;
const MAX_RETRY_AFTER_MS = 5 * 60_000;
const EDGE_HOLD_MS = 60_000;
export const BIO_PAGE_TTL_MS = 10_000;

const SLOW_DOWN_CODES = new Set(['tooManyRequests', 'rateLimited']);

export interface Clock {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

const systemClock: Clock = {
  now: Date.now,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/**
 * Wraps a transport so that requests leave one at a time and no faster than a token bucket
 * allows: `BURST` at once, then one every `REFILL_MS`. When the site says to slow down, or its
 * edge refuses a request, everything is held for a while, and calls made during the hold fail at
 * once instead of queueing. Nothing is ever sent a second time.
 */
export function paced(transport: Transport, clock: Clock = systemClock): Transport {
  let tokens = BURST;
  let refilledAt = clock.now();
  let previous: Promise<unknown> = Promise.resolve();
  let hold = { until: 0, reason: '' };

  function refuseDuringHold(): void {
    const remaining = hold.until - clock.now();
    if (remaining <= 0) return;
    throw new PacingError(
      `Requests to fakecrime.bio are on hold for another ${seconds(remaining)} seconds because ` +
        `${hold.reason}. This call was not sent. Wait that long, then continue.`,
    );
  }

  /** Takes a token, possibly one that is only refilled later, and returns when it is good. */
  function reserve(): number {
    const now = clock.now();
    tokens = Math.min(BURST, tokens + (now - refilledAt) / REFILL_MS);
    refilledAt = now;
    const wait = Math.max(0, 1 - tokens) * REFILL_MS;
    if (wait > MAX_WAIT_MS) {
      throw new PacingError(
        'fakecrime-mcp paces its requests to fakecrime.bio, and this one would have waited more ' +
          `than ${seconds(MAX_WAIT_MS)} seconds for its turn. It was not sent. Make fewer calls ` +
          'at once and continue in a moment.',
      );
    }
    tokens -= 1;
    return now + wait;
  }

  async function sendInTurn(request: WireRequest, readyAt: number): Promise<WireResponse> {
    const wait = readyAt - clock.now();
    if (wait > 0) await clock.sleep(wait);
    refuseDuringHold();

    const response = await transport(request);
    if (saysSlowDown(response)) {
      const pause = retryAfterMs(response.headers['retry-after'], clock.now());
      hold = { until: clock.now() + pause, reason: 'the site asked this server to slow down' };
      throw new PacingError(
        'fakecrime.bio answered that it is getting too many requests. This server sends it ' +
          `nothing for the next ${seconds(pause)} seconds. Wait that long, then continue.`,
      );
    }
    if (isEdgeRefusal(response)) {
      hold = {
        until: clock.now() + EDGE_HOLD_MS,
        reason: "the site's protection refused a request",
      };
    }
    return response;
  }

  return async (request) => {
    refuseDuringHold();
    const readyAt = reserve();
    const turn = previous.then(() => sendInTurn(request, readyAt));
    previous = turn.catch(() => undefined);
    return turn;
  };
}

function saysSlowDown({ status, headers, text }: WireResponse): boolean {
  if (status === 429) return true;
  if (!headers['content-type']?.includes('application/json')) return false;
  try {
    return SLOW_DOWN_CODES.has(JSON.parse(text)?.code);
  } catch {
    return false;
  }
}

/** `Retry-After` holds a number of seconds or an HTTP date. */
function retryAfterMs(header: string | undefined, now: number): number {
  const pause = /^\d+$/.test(header ?? '') ? Number(header) * 1000 : Date.parse(header ?? '') - now;
  return pause > 0 ? Math.min(pause, MAX_RETRY_AFTER_MS) : DEFAULT_RETRY_AFTER_MS;
}

function seconds(ms: number): number {
  return Math.ceil(ms / 1000);
}
