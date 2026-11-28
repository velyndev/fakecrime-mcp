import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll } from 'vitest';
import type { WireResponse } from '../src/fakecrime/transport.js';
import type { Bio } from '../src/fakecrime/types.js';

export const sampleBio: Bio = {
  id: 4182,
  slug: 'moth',
  username: 'Moth',
  role: 'user',
  verified: false,
  has_premium: true,
  deletion_pending: false,
  alias_limit: 3,
  views: 1290,
  discord: null,
  invited_by: null,
  created_at: '2024-03-09T18:22:41.000Z',

  description: '[b]Night shift[/b][br]lamps welcome',
  location: 'Under the porch light',
  join_date: 'Month and Year',

  aliases: [{ id: 7, name: 'lamp' }],
  assets: {
    avatar: 'https://cdn.example/avatars/4182.png',
    banner: null,
    background: 'https://cdn.example/backgrounds/4182.mp4',
    favicon: null,
    custom_font: null,
    custom_cursor: null,
  },
  visibility: {
    views_position: 'Box Top Right',
    user_id_position: 'Hidden',
    show_reveal_screen: true,
    hide_watermark: false,
  },
  embed: {
    site_name: 'moth',
    title: 'Moth',
    description: null,
    color: '#a8cbe6',
    image_size: 'Small',
    image: null,
  },
  songs: [
    {
      id: 31,
      name: 'Porch Light',
      url: null,
      cover: null,
      background: null,
      audio: 'https://cdn.example/audio/31.mp3',
      hidden_at: null,
    },
  ],
  badges: [
    {
      id: 501,
      badge: 'Early Supporter',
      custom_badge_id: null,
      custom_badge_icon: null,
      color: null,
      hidden_at: null,
    },
    {
      id: 502,
      badge: null,
      custom_badge_id: 9,
      custom_badge_icon: 'https://cdn.example/badges/9.png',
      color: '#ffcc00',
      hidden_at: '2025-01-02T03:04:05.000Z',
    },
  ],
  links: [
    {
      id: 11,
      icon: 'GitHub',
      custom_icon: null,
      color: null,
      title: 'Code',
      description: null,
      url: 'https://github.example/moth',
      copyable_text: null,
      style: 'Icon',
      type: 'URL',
      hidden_at: null,
    },
    {
      id: 12,
      icon: 'Discord',
      custom_icon: null,
      color: '#5865f2',
      title: 'Tag',
      description: 'Click to copy',
      url: null,
      copyable_text: 'moth#0001',
      style: 'Box',
      type: 'Copyable Text',
      hidden_at: '2025-06-01T00:00:00.000Z',
    },
  ],
  showcases: [
    {
      id: 21,
      title: 'On repeat',
      type: 'Spotify Track',
      content: 'https://open.spotify.example/track/abc',
      hidden_at: null,
    },
  ],
  tags: [{ id: 41, tag: 'nocturnal', color: null, hidden_at: null }],

  layout: 'Default',
  alignment: 'Center',
  placement: 'Center',
  page_zoom: '100',
  theme_color: '#a8cbe6',
  icon_color: '#ffffff',
  icon_glow: true,
  primary_text_color: '#ffffff',
  secondary_text_color: '#b3b3b3',
  box_color: '#101014',
  box_opacity: '80',
  box_width: '640',
  box_spacing: '16',
  box_blur: '12',
  box_radius: '18',
  box_shadow_color: '#000000',
  box_shadow_opacity: '40',
  box_tilt: 'Standard',
  box_tilt_area: 'Box',
  border_width: '1',
  border_color: '#a8cbe6',
  border_opacity: '60',
  border_style: 'Solid',
  border_animation: 'Glow',
  border_animation_speed: '2500',
  background_size: 'Cover',
  background_blur: '4',
  background_opacity: '70',
  background_color: '#050508',
  background_sound: false,
  parallax: 'None',
  banner_opacity: '100',
  banner_blur: '0',
  avatar_decoration: null,
  avatar_radius: '50',
  font: 'Sora',

  username_sparkles: 'White',
  username_animation: 'Shine',
  username_animation_speed: '3000',
  username_glow: true,
  page_overlay: 'Fireflies',
  page_overlay_area: 'Background',
  page_enter_animation: 'Zoom In',
  page_enter_animation_speed: '600',
  cursor: 'System',
  cursor_trail: 'None',
  click_effect: 'Ripple',
  click_sound: 'None',
  reveal_screen_blur: '20',
  reveal_screen_text: 'Click to enter',

  page_title: 'moth',
  page_title_animation: 'Typing',
  page_title_animation_speed: '400',

  track_player: 'Top Bar',
  track_playback_mode: 'Shuffle',
  track_cover_animation: 'Spin',
};

const labelledAsValues = (...values: string[]) =>
  Object.fromEntries(values.map((value) => [value, value]));

/**
 * The `options` prop under the names the site gives its lists. Each list maps a value to its
 * label, and the two differ in `pageOverlayArea` and `avatarDecoration`.
 */
export const sampleOptions = {
  embedImageSize: labelledAsValues('Small', 'Big'),
  backgroundSize: labelledAsValues('Contain', 'Cover'),
  linkStyle: labelledAsValues('Icon', 'Box', 'Card'),
  linkType: labelledAsValues('URL', 'Copyable Text', 'Email'),
  musicPlaybackMode: labelledAsValues('Normal', 'Shuffle'),
  musicCoverAnimation: labelledAsValues('None', 'Spin'),
  musicPlayer: labelledAsValues('None', 'Top Bar'),
  boxTilt: labelledAsValues('None', 'Standard'),
  boxTiltArea: labelledAsValues('Box', 'Full Page'),
  parallax: labelledAsValues('None', 'Parallax'),
  borderStyle: labelledAsValues('Dashed', 'Solid'),
  borderAnimation: labelledAsValues('None', 'Glow'),
  layout: labelledAsValues('Default', 'Simple', 'Split'),
  alignment: labelledAsValues('Left', 'Center', 'Right'),
  placement: labelledAsValues('Top', 'Center', 'Bottom'),
  pageEnterAnimation: labelledAsValues('None', 'Zoom In'),
  pageOverlay: labelledAsValues('None', 'Fireflies'),
  pageOverlayArea: { 'Full Page': 'Full Page', Background: 'Background Only' },
  sparkles: labelledAsValues('None', 'White'),
  cursor: labelledAsValues('System', 'Mini'),
  cursorTrail: labelledAsValues('None', 'Ghost'),
  clickEffect: labelledAsValues('None', 'Ripple'),
  clickSound: labelledAsValues('None', 'Blip'),
  avatarDecoration: { None: 'None', 'Moon Halo': 'Moon Halo (Premium)' },
  pageTitleAnimation: labelledAsValues('None', 'Typing'),
  usernameAnimation: labelledAsValues('None', 'Shine'),
  showcaseType: labelledAsValues('Discord Presence', 'Spotify Track'),
  joinDate: labelledAsValues('Hidden', 'Year'),
  pillPosition: labelledAsValues('Hidden', 'Box Top Right'),
};

/** A dashboard page with one component for each set of props given. */
export function flightPage(...components: Record<string, unknown>[]): string {
  return [
    '0:{"b":"build-7f3a","f":[["children","bio","children","customization"]]}',
    '1:I[3912,["3912","static/chunks/3912-5d0c.js"],"CustomizationForm"]',
    ...components.map((props, index) => `${index + 2}:["$","$L1",null,${JSON.stringify(props)}]`),
    '',
  ].join('\n');
}

export function envelope(
  status: number,
  code: string,
  message: string,
  data: unknown = null,
): Response {
  return new Response(JSON.stringify({ status, code, message, data }), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function flightResponse(...components: Record<string, unknown>[]): Response {
  return new Response(flightPage(...components), {
    headers: { 'content-type': 'text/x-component' },
  });
}

const SITE = 'https://fakecrime.bio';
const landedOn = new WeakMap<Response, string>();

/** A `Response` in the shape the client's transport returns. */
export async function wire(response: Response): Promise<WireResponse> {
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    url: landedOn.get(response) ?? `${SITE}/`,
    text: await response.text(),
  };
}

/**
 * What a dashboard page can answer a signed-out browser: the layout as usual, and an error row
 * that redirects to `target` where the content would be.
 */
export function redirectedPage(target = '/login?redirect=%2Fbio%2Fcustomization'): Response {
  const rows = [
    '0:{"b":"build-7f3a","f":[["children","bio","children","customization"]]}',
    '1:I[3912,["3912","static/chunks/3912-5d0c.js"],"DashboardLayout"]',
    '2:["$","$L1",null,{"children":"$L20"}]',
    `20:E{"digest":"NEXT_REDIRECT;replace;${target};307;"}`,
    '',
  ];
  return new Response(rows.join('\n'), { headers: { 'content-type': 'text/x-component' } });
}

/** What a signed-out browser ends up with once it has followed the site's redirect: the login page. */
export function loginRedirect(): Response {
  const response = flightResponse({});
  landedOn.set(response, `${SITE}/login?redirect=%2Fbio%2Fcustomization`);
  return response;
}

/** Ports that were free a moment ago, for a bridge that must stay out of the way of a real one. */
export async function freePorts(count: number): Promise<number[]> {
  const servers = Array.from({ length: count }, () => createServer().listen(0, '127.0.0.1'));
  await Promise.all(servers.map((server) => once(server, 'listening')));
  const ports = servers.map((server) => (server.address() as AddressInfo).port);
  await Promise.all(servers.map((server) => promisify(server.close.bind(server))()));
  return ports;
}

/**
 * Keeps a temporary directory with the named files for the duration of a test file. Each file
 * holds `bytes of <name>`. Returns a function that gives the path of a name in that directory.
 */
export function tempFiles(names: string[]): (name: string) => string {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'fakecrime-mcp-'));
    await Promise.all(names.map((name) => writeFile(join(dir, name), `bytes of ${name}`)));
  });
  afterAll(() => rm(dir, { recursive: true, force: true }));
  return (name) => join(dir, name);
}
