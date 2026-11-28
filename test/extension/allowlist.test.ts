import { describe, expect, it } from 'vitest';
import { allowedPath } from '../../extension/allowlist.js';

describe('allowedPath', () => {
  it.each([
    ['GET', '/api/session'],
    ['GET', '/bio/customization?_rsc'],
    ['GET', '/bio/links?_rsc'],
    ['GET', '/imagehost/configuration?_rsc'],
    ['PATCH', '/api/bio'],
    ['PATCH', '/api/bio/profile'],
    ['POST', '/api/bio/links'],
    ['POST', '/api/bio/profile/aliases/7/swap'],
    ['DELETE', '/api/bio/links/12/icon'],
    ['POST', '/api/bio/customization/avatar'],
    ['PATCH', '/api/imagehost/configuration'],
    ['POST', '/api/imagehost/upload'],
    ['GET', '/dashboard?_rsc'],
    ['GET', '/imagehost/gallery?_rsc'],
    ['DELETE', '/api/imagehost/gallery/9012'],
    ['DELETE', '/api/imagehost/gallery/a1_b-2'],
    ['GET', '/bio/badges/custom?_rsc'],
    ['GET', '/bio/badges/custom/9?_rsc'],
    ['PATCH', '/api/bio/badges/custom/9'],
    ['POST', '/api/bio/badges/custom/9/icon'],
    ['POST', '/api/bio/badges/custom/9/users'],
    ['DELETE', '/api/bio/badges/custom/9/users/77'],
  ])('lets %s %s through unchanged', (method, path) => {
    expect(allowedPath(method, path)).toBe(path);
  });

  it.each([
    ['POST', '/api/session'],
    ['GET', '/api/account'],
    ['PATCH', '/api/account/password'],
    ['DELETE', '/api/account'],
    ['GET', '/api/sessions'],
    ['GET', '/account/settings'],
    ['GET', '/'],
    ['GET', '/login'],
    ['POST', '/bio/customization'],
    ['GET', '/biography'],
    ['PATCH', '/api/biography'],
    ['GET', '/imagehost/gallery/9012'],
    ['POST', '/imagehost/gallery'],
    ['POST', '/dashboard'],
    ['GET', '/dashboard/orders'],
    ['GET', '/api/views/monthly'],
    ['GET', '/api/imagehost/gallery/9012'],
    ['POST', '/api/imagehost/gallery/9012'],
    ['PATCH', '/api/imagehost/gallery/9012'],
    ['DELETE', '/api/imagehost/gallery/9012/all'],
    ['DELETE', '/api/imagehost/gallery/90 12'],
    ['DELETE', '/api/imagehost/gallery/%20'],
    ['GET', '/imagehost/configuration/secret'],
    ['GET', '/api/imagehost/configuration'],
    ['DELETE', '/api/imagehost/upload'],
    ['POST', '/api/imagehost/upload/12'],
    ['DELETE', '/api/imagehost/uploads/12'],
    ['get', '/api/session'],
    ['PATCH', '/api//bio'],
  ])('refuses %s %s as off the list', (method, path) => {
    expect(() => allowedPath(method, path)).toThrow(
      `The fakecrime-mcp extension refused ${method} ${path}: it reaches the bio and image ` +
        'host routes of fakecrime.bio only.',
    );
  });

  it.each([
    'https://fakecrime.bio/api/bio',
    'https://evil.example/api/bio',
    '//evil.example/api/bio',
    '/\\evil.example/api/bio',
    'api/bio',
    '',
    '//[',
  ])('refuses "%s", which is not a path on the site', (path) => {
    expect(() => allowedPath('PATCH', path)).toThrow(
      'it takes a path on fakecrime.bio that starts with "/".',
    );
  });

  it.each([
    '/api/bio/../account',
    '/api/bio/../../api/bio/links',
    '/api/bio/..',
    '/api/bio/%2e%2e/account',
    '/api/bio/.%2E/account',
    '/api/bio/%2E./account',
    '/api/bio/..%2faccount',
    '/api/bio\\..\\account',
    '/api/bio/links?next=..',
  ])('refuses "%s" for its ".."', (path) => {
    expect(() => allowedPath('PATCH', path)).toThrow(
      `The fakecrime-mcp extension refused PATCH ${path}: a path must not contain "..".`,
    );
  });

  it.each(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])(
    'refuses %s on the gallery route without an id, which deletes every upload',
    (method) => {
      for (const path of [
        '/api/imagehost/gallery',
        '/api/imagehost/gallery/',
        '/api/imagehost/gallery?id=9012',
        '/api/imagehost/gallery/.',
        '/api/imagehost/gallery/%2e',
        '/api/imagehost/gallery#9012',
      ]) {
        expect(() => allowedPath(method, path), path).toThrow('only.');
      }
      for (const path of ['/api/imagehost/gallery/9012/..', '/api/imagehost/gallery/%2E%2e']) {
        expect(() => allowedPath(method, path), path).toThrow('".."');
      }
    },
  );

  it('checks and returns the path in its normalised form', () => {
    expect(allowedPath('PATCH', '/api/bio/./links')).toBe('/api/bio/links');
    expect(allowedPath('PATCH', '/api\\bio\\links')).toBe('/api/bio/links');
    expect(allowedPath('GET', '/bio/links?_rsc#top')).toBe('/bio/links?_rsc');
    expect(() => allowedPath('GET', '/bio/./../api/account')).toThrow('".."');
    expect(() => allowedPath('GET', '/api/./account')).toThrow('only.');
  });
});
