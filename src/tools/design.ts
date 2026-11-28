import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  asStored,
  choice,
  color,
  describeError,
  number,
  OVERWRITE,
  patch,
  PLAN_NOTE,
  requireChanges,
  text,
  toggle,
  tool,
  type ToolContext,
} from './shared.js';

type Changes = Record<string, unknown>;

// The embed arguments carry a prefix so that `embed_title` cannot be taken for `page_title`. The
// site's own names for them have none.
const EMBED_PREFIX = 'embed_';

const opacity = (of: string) => number(`Opacity of ${of}, from 0 (transparent) to 100 (opaque).`);
const speed = (of: string) =>
  number(`Speed of ${of}, as a duration in milliseconds from 100 up. Larger is slower.`);

export const DESIGN = z
  .strictObject({
    layout: choice('layout', 'Overall arrangement of the page.'),
    alignment: choice('alignment', 'Horizontal alignment of the content.'),
    placement: choice('placement', 'Vertical position of the content on the page.'),
    page_zoom: number('Zoom of the whole page.'),
    theme_color: color('Accent color of the page.'),
    icon_color: color('Color of the icons.'),
    icon_glow: toggle('Whether the icons glow.'),
    primary_text_color: color('Color of the main text.'),
    secondary_text_color: color('Color of the less prominent text.'),
    box_color: color('Fill color of the box.'),
    box_opacity: opacity('the box fill'),
    box_width: number('Width of the box.'),
    box_spacing: number('Spacing of the content inside the box.'),
    box_blur: number('Blur of the box.'),
    box_radius: number('Corner radius of the box.'),
    box_shadow_color: color('Color of the box shadow.'),
    box_shadow_opacity: opacity('the box shadow'),
    box_tilt: choice('box_tilt', 'How the box tilts with the pointer.'),
    box_tilt_area: choice('box_tilt_area', 'Area in which pointer movement tilts the box.'),
    border_width: number('Width of the box border.'),
    border_color: color('Color of the box border.'),
    border_opacity: opacity('the box border'),
    border_style: choice('border_style', 'Line style of the box border.'),
    border_animation: choice('border_animation', 'Animation of the box border.'),
    border_animation_speed: speed('the border animation'),
    background_size: choice('background_size', 'How the background image or video fills the page.'),
    background_blur: number('Blur of the background.'),
    background_opacity: opacity('the background image or video'),
    background_color: color('Color of the page background.'),
    background_sound: toggle('Whether a video background plays with sound.'),
    parallax: choice('parallax', 'Parallax movement of the background.'),
    banner_opacity: opacity('the banner'),
    banner_blur: number('Blur of the banner.'),
    avatar_decoration: choice(
      'avatar_decoration',
      'Decoration around the avatar. The choices depend on the account, so they are listed ' +
        'only when the site provided them.',
    ),
    avatar_radius: number('Corner radius of the avatar.'),
    font: choice('font', 'Font of the page.'),
  })
  .partial();

export const EFFECTS = z
  .strictObject({
    username_sparkles: choice('username_sparkles', 'Color of the sparkles around the username.'),
    username_animation: choice('username_animation', 'Animation of the username.'),
    username_animation_speed: speed('the username animation'),
    username_glow: toggle('Whether the username glows.'),
    page_overlay: choice('page_overlay', 'Effect layered over the page.'),
    page_overlay_area: choice('page_overlay_area', 'Part of the page the overlay covers.'),
    page_enter_animation: choice('page_enter_animation', 'Animation played when the page opens.'),
    page_enter_animation_speed: speed('the page enter animation'),
    cursor: choice('cursor', 'Mouse cursor shown on the page.'),
    cursor_trail: choice('cursor_trail', 'Effect that follows the cursor.'),
    click_effect: choice('click_effect', 'Visual effect shown where a visitor clicks.'),
    click_sound: choice('click_sound', 'Sound played when a visitor clicks.'),
    reveal_screen_blur: number('Blur of the reveal screen in pixels, from 0 to 100.'),
    reveal_screen_text: text(
      'Text on the reveal screen, up to 1000 characters and 10 lines. It takes bracket tags such ' +
        'as [b]bold[/b]; `get_options` lists them all under `text_formatting`.',
    ),
  })
  .partial();

const METADATA = z
  .strictObject({
    page_title: text('Title shown in the browser tab.'),
    page_title_animation: choice('page_title_animation', 'Animation of the browser tab title.'),
    page_title_animation_speed: speed('the browser tab title animation'),
    embed_site_name: text('Site name shown in the embed.'),
    embed_title: text('Title of the embed. This is not the browser tab title.'),
    embed_description: text('Description text of the embed.'),
    embed_color: color('Accent color of the embed.'),
    embed_image_size: choice('embed_image_size', 'Size of the image in the embed.'),
  })
  .partial();

export const MUSIC_PLAYER = z
  .strictObject({
    track_player: choice('track_player', 'Form of the music player on the page.'),
    track_playback_mode: choice('track_playback_mode', 'Order in which the songs play.'),
    track_cover_animation: choice('track_cover_animation', 'Animation of the song cover.'),
  })
  .partial();

const EMBED_FIELDS = ['site_name', 'title', 'description', 'color', 'image_size'] as const;

function splitMetadata(changes: Changes): { tabTitle: Changes; embed: Changes } {
  const tabTitle: Changes = {};
  const embed: Changes = {};
  for (const [name, value] of Object.entries(changes)) {
    if (name.startsWith(EMBED_PREFIX)) embed[name.slice(EMBED_PREFIX.length)] = value;
    else tabTitle[name] = value;
  }
  return { tabTitle, embed };
}

// The two groups go to different routes, so the first can be saved when the second fails. The
// embed route takes the embed only as a whole and does not say which field it misses, so the
// current embed goes out with the changes laid over it, and a value that is not set goes as "".
async function saveMetadata(ctx: ToolContext, changes: Changes): Promise<string> {
  const fields = requireChanges(changes, 'setting');
  const { tabTitle, embed } = splitMetadata(changes);
  const saved = Object.keys(tabTitle);
  const current = Object.keys(embed).length > 0 ? (await ctx.client.bio()).embed : undefined;

  if (saved.length > 0) {
    await ctx.client.send('PATCH', '/api/bio', { json: asStored(tabTitle) });
  }
  if (current) {
    const whole = Object.fromEntries(EMBED_FIELDS.map((field) => [field, current[field] ?? '']));
    try {
      await ctx.client.send('PATCH', '/api/bio/metadata/embed', { json: { ...whole, ...embed } });
    } catch (error) {
      if (saved.length === 0) throw error;
      const note = `This error concerns the embed fields only. Already saved: ${saved.join(', ')}.`;
      throw new Error(describeError(error, note));
    }
  }
  return `Updated ${fields.join(', ')}.`;
}

export function registerDesignTools(server: McpServer, ctx: ToolContext): void {
  const save = tool((changes: Changes) => patch(ctx, '/api/bio', changes, 'setting'));

  server.registerTool(
    'update_design',
    {
      title: 'Update design',
      description:
        "Change the look of the signed-in user's fakecrime.bio page: layout, colors, font, the " +
        'box (the panel that holds the profile content) and its border, the background, the ' +
        'banner and the avatar. Only the settings given are changed. The design section of ' +
        '`get_bio` returns the current values, which also show the scale of the numeric ' +
        `settings. ${PLAN_NOTE}`,
      inputSchema: DESIGN,
      annotations: OVERWRITE,
    },
    save,
  );

  server.registerTool(
    'update_effects',
    {
      title: 'Update effects',
      description:
        "Change the effects of the signed-in user's fakecrime.bio page: username effects, the " +
        'page overlay, the page enter animation, the cursor, click effects, and the blur and ' +
        'text of the reveal screen (the screen a visitor clicks to open the page, switched on ' +
        'with `update_visibility`). Only the settings given are changed. The effects section of ' +
        `\`get_bio\` returns the current values. ${PLAN_NOTE}`,
      inputSchema: EFFECTS,
      annotations: OVERWRITE,
    },
    save,
  );

  server.registerTool(
    'update_metadata',
    {
      title: 'Update tab title and link preview',
      description:
        "Change how the signed-in user's fakecrime.bio page appears outside the page itself: " +
        'the browser tab title (`page_title` arguments) and the embed, the link preview shown ' +
        'where the page URL is shared (`embed_` arguments). Only the settings given are changed: ' +
        'the site takes the embed only as a whole, so the tool reads it first and sends it back ' +
        'with the changes. The metadata section of `get_bio` returns the current values. The ' +
        'two groups are saved one after the other: if the embed fields fail after the tab title ' +
        'fields were saved, ' +
        `the error says so. ${PLAN_NOTE}`,
      inputSchema: METADATA,
      annotations: OVERWRITE,
    },
    tool((changes: Changes) => saveMetadata(ctx, changes)),
  );

  server.registerTool(
    'update_music_player',
    {
      title: 'Update music player',
      description:
        "Change the music player of the signed-in user's fakecrime.bio page: its form, the " +
        'playback order and the cover animation. Only the settings given are changed. The songs ' +
        'section of `get_bio` returns the current values.',
      inputSchema: MUSIC_PLAYER,
      annotations: OVERWRITE,
    },
    save,
  );
}
