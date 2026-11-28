import { describe, expect, it } from 'vitest';
import { findObjects, findProp, redirectTargets } from '../src/fakecrime/flight.js';

const longText = [
  'Zeile eins: Grüße aus dem Keller',
  'line two quotes "defaults":{ not json } and leaves a brace open {',
  'Ελληνικά, 日本語',
].join('\n');

// A text row has no trailing newline, so row 3 starts right after its last byte.
const payload = [
  '0:{"b":"build-7f3a","f":[["children","bio","children","customization"]]}\n',
  '1:I[3912,["3912","static/chunks/3912-5d0c.js"],"BioForm"]\n',
  `2:T${Buffer.byteLength(longText).toString(16)},${longText}`,
  '3:["$","aside",null,{"children":["$","$L1",null,{"defaults":"$7:props:children:props:defaults"}]}]\n',
  '4:["$","$L5",null,{"defaults":{"sub_domain":"moth","embed_color":"#101010"},"options":"$7:props:children:props:options"}]\n',
  String.raw`7:["$","div",null,{"className":"panel","children":["$","$L1",null,{"defaults":{"id":4182,"slug":"moth","location":"$$HOME is {not] json","description":"She said \"hi\" } and left \\","page_title":"Grüße, 日本語","avatar_decoration":"$undefined","about":"$2","links":[{"id":11,"title":"a ] b","hidden_at":null}]},"options":{"layout":{"Default":"Default","Simple":"Simple"},"borderStyle":{"Dashed":"Dashed"}}}]}]`,
  '\n',
  '8:["$","$L1",null,{"defaults":"$7:props:children:props:defaults","links":"$7:props:children:props:defaults:links"}]\n',
].join('');

function hasId(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && 'id' in value;
}

describe('findProp', () => {
  it('returns the first occurrence whose value is an object, skipping string references', () => {
    expect(findProp(payload, 'defaults')).toEqual({ sub_domain: 'moth', embed_color: '#101010' });
  });

  it('lets accept choose between props that share a name', () => {
    expect(findProp(payload, 'defaults', hasId)).toMatchObject({ id: 4182, slug: 'moth' });
  });

  it('cuts the value correctly around braces, brackets and escaped quotes inside strings', () => {
    const bio = findProp(payload, 'defaults', hasId);
    expect(bio?.description).toBe('She said "hi" } and left \\');
    expect(bio?.links).toEqual([{ id: 11, title: 'a ] b', hidden_at: null }]);
  });

  it('decodes the flight string encodings and leaves other text alone', () => {
    const bio = findProp(payload, 'defaults', hasId);
    expect(bio?.location).toBe('$HOME is {not] json');
    expect(bio?.avatar_decoration).toBeUndefined();
    expect(bio?.page_title).toBe('Grüße, 日本語');
  });

  it('returns a date as its ISO text and leaves other text that starts with $D alone', () => {
    const row = String.raw`1:{"upload":{"created_at":"$D2026-10-30T00:02:04.000Z","name":"$$Draft.png","sizes":["$D2026-01-01T00:00:00.000Z"]}}`;

    expect(findProp(`${row}\n`, 'upload')).toEqual({
      created_at: '2026-10-30T00:02:04.000Z',
      name: '$Draft.png',
      sizes: ['2026-01-01T00:00:00.000Z'],
    });
  });

  it('resolves a reference to a text row, whose length is counted in bytes', () => {
    expect(findProp(payload, 'defaults', hasId)?.about).toBe(longText);
  });

  it('finds array props', () => {
    expect(findProp(payload, 'links')).toEqual([{ id: 11, title: 'a ] b', hidden_at: null }]);
  });

  it('finds a prop that follows a string reference in the same row', () => {
    expect(findProp(payload, 'options')).toEqual({
      layout: { Default: 'Default', Simple: 'Simple' },
      borderStyle: { Dashed: 'Dashed' },
    });
  });

  it('keeps a row reference that does not point at a text row', () => {
    expect(findProp('1:{"defaults":{"id":1,"avatar":"$9"}}\n', 'defaults')).toEqual({
      id: 1,
      avatar: '$9',
    });
  });

  it('returns undefined when the prop is missing, only referenced, or cut off', () => {
    expect(findProp(payload, 'aliases')).toBeUndefined();
    expect(findProp('8:{"defaults":"$7:props:defaults"}\n', 'defaults')).toBeUndefined();
    expect(findProp('1:{"defaults":{"id":1,"slug":"mo', 'defaults')).toBeUndefined();
    expect(findProp(payload, 'defaults', () => false)).toBeUndefined();
  });
});

describe('findObjects', () => {
  const page = [
    '0:{"b":"build-7f3a"}\n',
    '1:I[3912,["3912","static/chunks/3912-5d0c.js"],"BadgeForm"]\n',
    `2:T${Buffer.byteLength(longText).toString(16)},${longText}`,
    '3:["$","$L1",null,{"customBadgeId":9,"name":"Moon Club","icon":"$undefined","about":"$2"}]\n',
    '4:HL["/_next/static/css/app.css","style"]\n',
    '5:["$","section",null,{"children":["$","$L6",null,{"customBadgeId":9,"isOwner":true,"users":[{"id":77,"slug":"moth","addedAt":"$D2026-11-02T08:15:00.000Z"},{"id":78,"slug":"lamp","addedAt":"$D2026-11-05T21:40:00.000Z"}]}]}]\n',
    '6:"$Sreact.suspense"\n',
    '7:E{"digest":"3912847561"}\n',
  ].join('');

  it('finds the objects of a shape wherever they sit, in the order of the payload', () => {
    expect(findObjects(page, (value) => 'slug' in value)).toEqual([
      { id: 77, slug: 'moth', addedAt: '2026-11-02T08:15:00.000Z' },
      { id: 78, slug: 'lamp', addedAt: '2026-11-05T21:40:00.000Z' },
    ]);
  });

  it('reaches plain values next to each other, decoded like the props of findProp', () => {
    const [settings, users] = findObjects(page, (value) => 'customBadgeId' in value);

    expect(settings).toEqual({
      customBadgeId: 9,
      name: 'Moon Club',
      icon: undefined,
      about: longText,
    });
    expect(users).toMatchObject({ customBadgeId: 9, isOwner: true });
  });

  it('is not misled by a text row that quotes such an object', () => {
    const quoting = 'see {"slug":"decoy"} in the docs\n9:{"slug":"decoy"}';
    const payload = `2:T${Buffer.byteLength(quoting).toString(16)},${quoting}3:{"slug":"moth"}\n`;

    expect(findObjects(payload, (value) => 'slug' in value)).toEqual([{ slug: 'moth' }]);
  });

  it('returns nothing for a page without such an object, and skips rows that are not JSON', () => {
    expect(findObjects(page, (value) => 'uploads' in value)).toEqual([]);
    expect(findObjects('1:not json\n2:{"slug":"moth"}\n', (value) => 'slug' in value)).toEqual([
      { slug: 'moth' },
    ]);
  });
});

describe('redirectTargets', () => {
  it('returns the address of a redirect that stands in for the content', () => {
    const page = [
      '0:{"b":"build-7f3a"}',
      '20:E{"digest":"NEXT_REDIRECT;replace;/login?redirect=%2Fbio%2Fcustomization;307;"}',
      '',
    ].join('\n');

    expect(redirectTargets(page)).toEqual(['/login?redirect=%2Fbio%2Fcustomization']);
  });

  it('returns every redirect and no other error row', () => {
    const page = [
      '7:E{"digest":"3912847561"}',
      'a:E{"digest":"NEXT_REDIRECT;push;/bio/links;307;"}',
      '1f:E{"digest":"NEXT_REDIRECT;replace;https://fakecrime.bio/login;307;"}',
      '',
    ].join('\n');

    expect(redirectTargets(page)).toEqual(['/bio/links', 'https://fakecrime.bio/login']);
  });

  it('finds nothing in a page that has its content, also when text quotes such a row', () => {
    expect(redirectTargets(payload)).toEqual([]);
    expect(
      redirectTargets('3:{"description":"\\"digest\\":\\"NEXT_REDIRECT;replace;/login;307;\\""}\n'),
    ).toEqual([]);
  });
});
