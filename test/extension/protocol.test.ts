import { describe, expect, it } from 'vitest';
import { fromServer } from '../../extension/protocol.js';

const request = {
  type: 'request',
  id: 'a1',
  method: 'POST',
  path: '/api/bio/music',
  headers: { Accept: 'application/json' },
};

const frame = (message: unknown) => JSON.stringify(message);

describe('fromServer', () => {
  it.each([
    ['a request without a body', request],
    ['a request with a text body', { ...request, body: '{"tag":"night"}' }],
    [
      'a request with a form',
      {
        ...request,
        form: [
          { name: 'name', value: 'Porch Light' },
          { name: 'audio', filename: 'porch.mp3', type: 'audio/mpeg', size: 0 },
        ],
      },
    ],
    ['a chunk', { type: 'chunk', id: 'a1', data: 'YWJj' }],
    ['a list of servers', { type: 'servers', ports: [24121, 24123] }],
    ['an empty list of servers', { type: 'servers', ports: [] }],
  ])('returns %s as it is', (_name, message) => {
    expect(fromServer(frame(message))).toEqual(message);
  });

  it.each([
    ['text that is not JSON', 'request'],
    ['an empty frame', ''],
    ['binary data', new Uint8Array([1, 2, 3])],
    ['null', 'null'],
    ['a list', '[]'],
    ['a type it does not know', frame({ ...request, type: 'shutdown' })],
    ['a message only the extension sends', frame({ type: 'ack', id: 'a1' })],
    ['a request without an id', frame({ ...request, id: undefined })],
    ['a request whose path is not text', frame({ ...request, path: 7 })],
    ['a request without headers', frame({ ...request, headers: undefined })],
    ['a request whose headers are a list', frame({ ...request, headers: ['Accept'] })],
    ['a request with a header that is not text', frame({ ...request, headers: { RSC: 1 } })],
    ['a request whose body is not text', frame({ ...request, body: { tag: 'night' } })],
    ['a request whose form is not a list', frame({ ...request, form: 'name=moth' })],
    ['a form part without a name', frame({ ...request, form: [{ value: 'moth' }] })],
    ['a form part that is nothing', frame({ ...request, form: [null] })],
    [
      'a file part without a size',
      frame({ ...request, form: [{ name: 'audio', filename: 'a.mp3', type: 'audio/mpeg' }] }),
    ],
    [
      'a file part with a negative size',
      frame({
        ...request,
        form: [{ name: 'audio', filename: 'a.mp3', type: 'audio/mpeg', size: -1 }],
      }),
    ],
    ['a chunk without data', frame({ type: 'chunk', id: 'a1' })],
    ['a chunk whose id is not text', frame({ type: 'chunk', id: 1, data: 'YWJj' })],
    ['a list of servers without ports', frame({ type: 'servers' })],
    ['a list of servers whose ports are text', frame({ type: 'servers', ports: '24121' })],
    [
      'a list of servers with a port that is not a number',
      frame({ type: 'servers', ports: ['1'] }),
    ],
    ['a list of servers with a fractional port', frame({ type: 'servers', ports: [24121.5] })],
  ])('returns nothing for %s', (_name, data) => {
    expect(fromServer(data)).toBeUndefined();
  });
});
