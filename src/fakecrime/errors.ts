import { BUNDLED } from '../extension.js';

export class FakecrimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class NotConnectedError extends FakecrimeError {
  constructor() {
    super(
      'The fakecrime-mcp browser extension is not connected. Open the browser where you are ' +
        'signed in to fakecrime.bio and check on its extensions page that fakecrime-mcp is ' +
        'installed and switched on, then try again. To install it, switch on Developer mode ' +
        `there, click "Load unpacked" and choose ${BUNDLED}.`,
    );
  }
}

export class NotLoggedInError extends FakecrimeError {
  constructor() {
    super(
      'The browser is signed out of fakecrime.bio. Sign in to fakecrime.bio in the browser that ' +
        'has the fakecrime-mcp extension, then try again.',
    );
  }
}

/** A 403 from the edge in front of the site: either a browser check or a plain block. */
export class EdgeBlockedError extends FakecrimeError {
  constructor(path: string, challenged: boolean) {
    super(
      (challenged
        ? `fakecrime.bio answered the request to ${path} with a browser check (HTTP 403). Open fakecrime.bio in the browser that has the fakecrime-mcp extension and complete the check there, then try again. `
        : `fakecrime.bio refused the request to ${path} before it reached the site (HTTP 403). This is a block by the protection in front of the site. Check that fakecrime.bio opens in the browser that has the fakecrime-mcp extension, then try again later. `) +
        'It is not a login problem, so signing in again will not help.',
    );
  }
}

/** An answer in which the site says no. Its message is the site's own. */
export class ApiError extends FakecrimeError {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class LayoutError extends FakecrimeError {
  constructor(path: string, prop: string) {
    super(
      `The page ${path} does not carry the "${prop}" data this server reads. ` +
        'fakecrime.bio has probably changed, and fakecrime-mcp needs an update.',
    );
  }
}

export class UnavailableError extends FakecrimeError {}

/** A request that was held back or refused so that the site is not flooded. */
export class PacingError extends FakecrimeError {}
