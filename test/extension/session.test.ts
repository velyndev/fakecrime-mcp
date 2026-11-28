import { describe, expect, it } from 'vitest';
import { signedIn } from '../../extension/session.js';
import { flightPage } from '../fixtures.js';

const SITE = 'https://fakecrime.bio';

const answer = (status: number, url: string, text: string) => ({ status, url: SITE + url, text });
const session = (data: unknown) =>
  answer(200, '/api/session', JSON.stringify({ code: 'ok', message: 'Done.', data }));

describe('signedIn', () => {
  it('takes the account /api/session returns as signed in, and none as signed out', () => {
    expect(signedIn('/api/session', session({ username: 'Moth', slug: 'moth' }))).toBe(true);
    expect(signedIn('/api/session', session(null))).toBe(false);
  });

  it('takes an answer from the login page as signed out', () => {
    const login = answer(200, '/login?redirect=%2Fbio%2Fcustomization', flightPage({}));

    expect(signedIn('/bio/customization?_rsc', login)).toBe(false);
  });

  it('takes a page that redirects to the login in its payload as signed out', () => {
    const page = [
      '0:{"b":"build-7f3a"}',
      '20:E{"digest":"NEXT_REDIRECT;replace;/login?redirect=%2Fbio%2Fcustomization;307;"}',
      '',
    ].join('\n');

    expect(signedIn('/bio/customization?_rsc', answer(200, '/bio/customization?_rsc', page))).toBe(
      false,
    );
  });

  it('takes any other successful answer as signed in', () => {
    const page = answer(200, '/bio/customization?_rsc', flightPage({ defaults: { id: 1 } }));
    const write = answer(200, '/api/bio/profile', '{"code":"ok","message":"Done.","data":null}');
    const elsewhere = answer(
      200,
      '/bio/customization?_rsc',
      '20:E{"digest":"NEXT_REDIRECT;replace;/bio/links;307;"}\n',
    );

    expect(signedIn('/bio/customization?_rsc', page)).toBe(true);
    expect(signedIn('/api/bio/profile', write)).toBe(true);
    expect(signedIn('/bio/customization?_rsc', elsewhere)).toBe(true);
  });

  it('learns nothing from an answer that failed or cannot be read', () => {
    expect(signedIn('/api/bio/profile', answer(422, '/api/bio/profile', '{}'))).toBeUndefined();
    expect(signedIn('/api/session', answer(403, '/api/session', '<html>'))).toBeUndefined();
    expect(signedIn('/api/session', answer(200, '/api/session', '<html>'))).toBeUndefined();
  });
});
