import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { LayoutError } from '../fakecrime/errors.js';
import { findObjects, findProp } from '../fakecrime/flight.js';
import { LIMITS, OPTIONS_SNAPSHOT, TEXT_FORMATTING } from '../fakecrime/reference.js';
import type { Bio } from '../fakecrime/types.js';
import { DESIGN, EFFECTS, MUSIC_PLAYER } from './design.js';
import { NO_ARGUMENTS, READ_ONLY, tool, type ToolContext } from './shared.js';

export const SECTIONS = [
  'profile',
  'design',
  'effects',
  'metadata',
  'assets',
  'links',
  'showcases',
  'tags',
  'songs',
  'badges',
  'account',
] as const;

export type Section = (typeof SECTIONS)[number];

/**
 * Sections built from several bio fields. Every other section is the bio field of the same name.
 * The design, effects and songs sections hold the settings their update tools take.
 */
const GROUPS: Partial<Record<Section, readonly string[]>> = {
  profile: ['username', 'slug', 'description', 'location', 'join_date', 'aliases', 'visibility'],
  design: Object.keys(DESIGN.shape),
  effects: Object.keys(EFFECTS.shape),
  metadata: ['page_title', 'page_title_animation', 'page_title_animation_speed', 'embed'],
  songs: [...Object.keys(MUSIC_PLAYER.shape), 'songs'],
  account: [
    'id',
    'role',
    'verified',
    'has_premium',
    'deletion_pending',
    'alias_limit',
    'views',
    'discord',
    'invited_by',
    'created_at',
  ],
};

const GROUPED_FIELDS = new Set(SECTIONS.flatMap((section) => GROUPS[section] ?? [section]));

/**
 * Arranges the flat bio object by section. Without a selection the result is the whole bio, with
 * fields this server does not know yet collected under `other` so new ones stay visible.
 */
export function groupBio(bio: Bio, sections?: readonly Section[]): Record<string, unknown> {
  const grouped: Record<string, unknown> = {};
  for (const section of sections ?? SECTIONS) {
    const fields = GROUPS[section];
    grouped[section] = fields ? pick(bio, fields) : bio[section];
  }
  if (sections) return grouped;

  const other = pick(
    bio,
    Object.keys(bio).filter((field) => !GROUPED_FIELDS.has(field)),
  );
  return Object.keys(other).length > 0 ? { ...grouped, other } : grouped;
}

function pick(bio: Bio, fields: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(fields.map((field) => [field, bio[field]]));
}

// The site names these lists after its own form fields, which differ from the bio fields. Its
// one list of positions serves two fields.
const RENAMED_LISTS: Record<string, string[]> = {
  musicPlayer: ['track_player'],
  musicPlaybackMode: ['track_playback_mode'],
  musicCoverAnimation: ['track_cover_animation'],
  sparkles: ['username_sparkles'],
  pillPosition: ['views_position', 'user_id_position'],
};

/** The site keys its lists in camelCase (`borderStyle`), while fields are named `border_style`. */
function fieldNames(name: string): string[] {
  return RENAMED_LISTS[name] ?? [name.replace(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`)];
}

/**
 * The built-in lists with the site's own laid over them. The site does not provide every list,
 * and a list it names in a way this server does not know still shows up under that name.
 */
async function choiceLists(ctx: ToolContext) {
  const fromSite: Record<string, string[]> = {};
  try {
    for (const [name, values] of Object.entries(await ctx.client.options())) {
      for (const field of fieldNames(name)) fromSite[field] = values;
    }
  } catch (error) {
    if (!(error instanceof LayoutError)) throw error;
  }
  return { choices: { ...OPTIONS_SNAPSHOT, ...fromSite }, from_site: Object.keys(fromSite) };
}

const DASHBOARD = '/dashboard';
const RANGE_SUFFIX = 'Data';

/**
 * The view statistics the dashboard page carries. Its chart holds one list of points per range,
 * under names such as `yearData`, next to the path of the all-time series, which is what marks
 * the chart here.
 */
function views(payload: string) {
  const [chart] = findObjects(payload, (value) => 'allTimePath' in value);
  if (!chart) throw new LayoutError(DASHBOARD, 'allTimePath');
  const breakdowns = findProp(payload, 'breakdowns', (value) => !Array.isArray(value));
  if (!breakdowns) throw new LayoutError(DASHBOARD, 'breakdowns');

  const ranges = Object.entries(chart).filter(
    ([name, points]) => name.endsWith(RANGE_SUFFIX) && Array.isArray(points),
  );
  return {
    over_time: Object.fromEntries(
      ranges.map(([name, points]) => [name.slice(0, -RANGE_SUFFIX.length), points]),
    ),
    ...breakdowns,
  };
}

export function registerBioTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'get_bio',
    {
      title: 'Get bio',
      description:
        "Read the current state of the signed-in user's fakecrime.bio page, a public profile page " +
        'with a description, links, badges, music and visual settings. Values are grouped by ' +
        'section, and list items carry the ids that the editing tools take. Numbers are returned ' +
        'as strings, and an item with `hidden_at` set is hidden on the page.',
      inputSchema: z.strictObject({
        sections: z
          .array(z.enum(SECTIONS))
          .min(1)
          .optional()
          .describe(
            'Sections to return; omit for all of them. profile: username, slug, description, ' +
              'location, aliases, visibility. design: layout, colors, box, border, background, ' +
              'avatar, font. effects: username, overlay, cursor, click and reveal screen effects. ' +
              'metadata: browser tab title and link preview embed. assets: URLs of uploaded files. ' +
              'songs: tracks and music player settings. account: id, plan, view count. ' +
              'badges can exceed 50 entries, so request it only when needed; ' +
              '`get_custom_badges` has the details of the custom ones.',
          ),
      }),
      annotations: READ_ONLY,
    },
    tool(async ({ sections }) => groupBio(await ctx.client.bio(), sections)),
  );

  server.registerTool(
    'get_options',
    {
      title: 'Get options',
      description:
        'List the allowed values of every fakecrime.bio setting that takes one of a fixed set ' +
        '(layout, font, cursor, link icon and so on), the length and range limits of the other ' +
        'fields, and the tag syntax for formatted text. Values are case-sensitive and must be ' +
        'sent exactly as listed. `from_site` names the lists that were just read from the site; ' +
        'the others are a built-in copy that can lag behind it, which is always the case for ' +
        'fonts, link icons and image host domains. `avatar_decoration` depends on the account ' +
        'and is listed only when the site provided it.',
      inputSchema: NO_ARGUMENTS,
      annotations: READ_ONLY,
    },
    tool(async () => ({
      ...(await choiceLists(ctx)),
      limits: LIMITS,
      text_formatting: TEXT_FORMATTING,
    })),
  );

  server.registerTool(
    'get_views',
    {
      title: 'Get views',
      description:
        "Read the view statistics of the signed-in user's fakecrime.bio page from the " +
        'dashboard. `over_time` has the views for each range the dashboard charts, as points ' +
        'with a date, hourly for today and monthly for the year. `referrers`, `countries` ' +
        '(ISO country codes) and `devices` break the views down by where they came from. The ' +
        'site updates these numbers periodically, not in real time. The total is `views` in ' +
        'the account section of `get_bio`.',
      inputSchema: NO_ARGUMENTS,
      annotations: READ_ONLY,
    },
    tool(async () => views(await ctx.client.page(DASHBOARD))),
  );
}
