import { describe, expect, it, vi } from 'vitest';
import { createRelay } from '../../extension/relay.js';

const TAB = 7;

const request = (fields: Record<string, unknown> = {}) => ({
  type: 'request',
  id: 'a1',
  method: 'PATCH',
  path: '/api/bio/profile',
  headers: { Accept: 'application/json' },
  body: '{"location":"Attic"}',
  ...fields,
});

const upload = () =>
  request({
    method: 'POST',
    path: '/api/bio/customization/avatar',
    body: undefined,
    form: [{ name: 'file', filename: 'avatar.png', type: 'image/png', size: 6 }],
  });

const chunk = (data: string) => ({ type: 'chunk', id: 'a1', data });

/** A relay on a tab whose content script answers requests with `answer` and confirms chunks. */
function setup(answer: () => unknown = () => ({ type: 'response', id: 'a1', status: 200 })) {
  const ready = vi.fn(async () => TAB);
  const send = vi.fn(async (_tab: number, message: { type: string }) =>
    message.type === 'request' ? answer() : true,
  );
  return { relay: createRelay({ ready, send }), ready, send };
}

describe('a request', () => {
  it('goes to the tab, and the answer of the content script comes back', async () => {
    const { relay, send } = setup();

    await expect(relay(request())).resolves.toEqual({ type: 'response', id: 'a1', status: 200 });
    expect(send.mock.calls).toEqual([[TAB, request()]]);
  });

  it('goes out with its path normalised', async () => {
    const { relay, send } = setup();
    await relay(request({ path: '/api/bio/./profile' }));

    expect(send.mock.calls[0]?.[1]).toMatchObject({ path: '/api/bio/profile' });
  });

  it('is refused with an error when it is off the allowlist, and no tab is touched', async () => {
    const { relay, ready, send } = setup();

    await expect(relay(request({ method: 'DELETE', path: '/api/account' }))).resolves.toEqual({
      type: 'error',
      id: 'a1',
      message:
        'The fakecrime-mcp extension refused DELETE /api/account: it reaches the bio and image ' +
        'host routes of fakecrime.bio only.',
    });
    expect(ready).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('fails with the reason when no tab can be made ready', async () => {
    const send = vi.fn();
    const relay = createRelay({
      ready: () => Promise.reject(new Error('No fakecrime.bio tab could be opened.')),
      send,
    });

    await expect(relay(request())).resolves.toEqual({
      type: 'error',
      id: 'a1',
      message: 'No fakecrime.bio tab could be opened.',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('fails with the reason when the tab goes away before it answers', async () => {
    const { relay, send } = setup(() => {
      throw new Error('The fakecrime.bio tab was closed.');
    });

    await expect(relay(request())).resolves.toMatchObject({
      type: 'error',
      message: 'The fakecrime.bio tab was closed.',
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('the chunks of an upload', () => {
  it('follow their request to its tab, each confirmed with an ack', async () => {
    let finish: (answer: unknown) => void = () => undefined;
    const { relay, send } = setup(() => new Promise((resolve) => (finish = resolve)));

    const answered = relay(upload());
    await expect(relay(chunk('YWJj'))).resolves.toEqual({ type: 'ack', id: 'a1' });
    await expect(relay(chunk('ZGVm'))).resolves.toEqual({ type: 'ack', id: 'a1' });
    finish({ type: 'response', id: 'a1', status: 200 });

    await expect(answered).resolves.toMatchObject({ type: 'response' });
    expect(send.mock.calls).toEqual([
      [TAB, upload()],
      [TAB, chunk('YWJj')],
      [TAB, chunk('ZGVm')],
    ]);
  });

  it('wait for the tab and arrive after the request when they come in early', async () => {
    let open: (tab: number) => void = () => undefined;
    const send = vi.fn(async (_tab: number, message: { type: string }) =>
      message.type === 'request' ? new Promise(() => undefined) : true,
    );
    const relay = createRelay({ ready: () => new Promise((resolve) => (open = resolve)), send });

    void relay(upload());
    const confirmed = relay(chunk('YWJj'));
    expect(send).not.toHaveBeenCalled();
    open(TAB);

    await expect(confirmed).resolves.toEqual({ type: 'ack', id: 'a1' });
    expect(send.mock.calls.map(([, message]) => message.type)).toEqual(['request', 'chunk']);
  });

  it('get no reply once their request has been answered', async () => {
    const { relay, send } = setup();
    await relay(upload());

    await expect(relay(chunk('YWJj'))).resolves.toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('get no reply when their request was refused', async () => {
    const { relay, send } = setup();
    await relay({ ...upload(), path: '/api/account/avatar' });

    await expect(relay(chunk('YWJj'))).resolves.toBeUndefined();
    expect(send).not.toHaveBeenCalled();
  });

  it('get no reply when the tab cannot take them', async () => {
    const send = vi.fn(async (_tab: number, message: { type: string }) => {
      if (message.type === 'chunk') throw new Error('The fakecrime.bio tab was closed.');
      return new Promise(() => undefined);
    });
    const relay = createRelay({ ready: async () => TAB, send });

    void relay(upload());
    await expect(relay(chunk('YWJj'))).resolves.toBeUndefined();
  });

  it('are not expected for a request without a form', async () => {
    let finish: (answer: unknown) => void = () => undefined;
    const { relay, send } = setup(() => new Promise((resolve) => (finish = resolve)));

    const answered = relay(request());
    await expect(relay(chunk('YWJj'))).resolves.toBeUndefined();
    finish({ type: 'response', id: 'a1', status: 200 });
    await answered;

    expect(send).toHaveBeenCalledTimes(1);
  });
});
