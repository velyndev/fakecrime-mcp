import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { describeSource, loadFile, type FileKind } from '../files.js';
import { ROUTES } from './lists.js';
import { idOf, OVERWRITE, text, tool, type ToolContext } from './shared.js';

const ASSETS = {
  avatar: { path: '/api/bio/customization/avatar', kind: 'imageOrVideo' },
  banner: { path: '/api/bio/customization/banner', kind: 'imageOrVideo' },
  background: { path: '/api/bio/customization/background', kind: 'imageOrVideo' },
  favicon: { path: '/api/bio/metadata/favicon', kind: 'image' },
  embed_image: { path: '/api/bio/metadata/embed/image', kind: 'image' },
  font: { path: '/api/bio/customization/font', kind: 'font' },
  cursor: { path: '/api/bio/customization/cursor', kind: 'cursor' },
} satisfies Record<string, { path: string; kind: FileKind }>;

const ASSET_TARGETS = [
  'avatar',
  'banner',
  'background',
  'favicon',
  'embed_image',
  'font',
  'cursor',
] as const;

const SONG_FILES = {
  audio: 'audio',
  cover: 'image',
  background: 'imageOrVideo',
} satisfies Record<string, FileKind>;

const linkId = idOf('link', 'links');
const songId = idOf('song', 'songs');

/**
 * Posts the file behind `source` to an upload route. Returns the URL of the stored file when the
 * site reports one.
 */
export async function uploadFile(
  ctx: ToolContext,
  path: string,
  source: string,
  kind: FileKind,
): Promise<string | undefined> {
  const { blob, name } = await loadFile(source, kind, ctx.allowLocalFiles);
  const form = new FormData();
  form.append('file', blob, name);
  const data = await ctx.client.send('POST', path, { form });
  if (data === null || typeof data !== 'object' || !('url' in data)) return undefined;
  return typeof data.url === 'string' ? data.url : undefined;
}

function uploaded(url: string | undefined, section: string) {
  return url === undefined
    ? `Uploaded. The ${section} section of \`get_bio\` has the new URL.`
    : { url };
}

export function registerAssetTools(server: McpServer, ctx: ToolContext): void {
  const sourceHelp = describeSource(ctx.allowLocalFiles);

  server.registerTool(
    'upload_asset',
    {
      title: 'Upload page file',
      description:
        'Upload a file as the avatar, banner, background, favicon, link preview image, font or ' +
        "cursor of the signed-in user's fakecrime.bio page. It replaces the file that is there.",
      inputSchema: z.strictObject({
        target: z
          .enum(ASSET_TARGETS)
          .describe(
            'The slot to fill. embed_image is the image of the link preview. favicon, ' +
              'embed_image, font and cursor need a premium account.',
          ),
        source: text(
          'The file: an image or video for avatar, banner and background, an image for ' +
            'favicon and embed_image, a ttf, otf, woff or woff2 file for font, and a png, gif ' +
            `or cur file of up to 1 MB for cursor. ${sourceHelp}`,
        ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ target, source }) => {
      const { path, kind } = ASSETS[target];
      // The embed image is the one file `get_bio` shows outside its assets section.
      const section = target === 'embed_image' ? 'metadata' : 'assets';
      return uploaded(await uploadFile(ctx, path, source, kind), section);
    }),
  );

  server.registerTool(
    'remove_asset',
    {
      title: 'Remove page file',
      description:
        'Remove the avatar, banner, background, favicon, link preview image, custom font or ' +
        "custom cursor of the signed-in user's fakecrime.bio page.",
      inputSchema: z.strictObject({
        target: z
          .enum(ASSET_TARGETS)
          .describe('The slot to empty. embed_image is the image of the link preview.'),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ target }) => {
      await ctx.client.send('DELETE', ASSETS[target].path);
      return `Removed the ${target}.`;
    }),
  );

  server.registerTool(
    'upload_link_icon',
    {
      title: 'Upload link icon',
      description:
        "Upload an image as the custom icon of a link on the signed-in user's fakecrime.bio " +
        'page. It is shown in place of the platform icon and replaces an earlier custom icon.',
      inputSchema: z.strictObject({
        link_id: linkId,
        source: text(`The image. ${sourceHelp}`),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ link_id, source }) => {
      const path = `${ROUTES.links}/${link_id}/icon`;
      return uploaded(await uploadFile(ctx, path, source, 'image'), 'links');
    }),
  );

  server.registerTool(
    'remove_link_icon',
    {
      title: 'Remove link icon',
      description:
        "Remove the custom icon of a link on the signed-in user's fakecrime.bio page, so that " +
        'the link shows its platform icon again.',
      inputSchema: z.strictObject({ link_id: linkId }),
      annotations: OVERWRITE,
    },
    tool(async ({ link_id }) => {
      await ctx.client.send('DELETE', `${ROUTES.links}/${link_id}/icon`);
      return `Removed the custom icon of link ${link_id}.`;
    }),
  );

  server.registerTool(
    'upload_song_file',
    {
      title: 'Upload song file',
      description:
        "Replace the audio file, cover or background of a song on the signed-in user's " +
        'fakecrime.bio page.',
      inputSchema: z.strictObject({
        song_id: songId,
        part: z
          .enum(['audio', 'cover', 'background'])
          .describe('Which file of the song to replace.'),
        source: text(
          'The file: an audio file for audio, an image for cover, an image or video for ' +
            `background. ${sourceHelp}`,
        ),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ song_id, part, source }) => {
      const path = `${ROUTES.songs}/${song_id}/${part}`;
      return uploaded(await uploadFile(ctx, path, source, SONG_FILES[part]), 'songs');
    }),
  );

  server.registerTool(
    'remove_song_file',
    {
      title: 'Remove song file',
      description:
        "Remove the cover or background of a song on the signed-in user's fakecrime.bio page. " +
        'The audio file cannot be removed, only replaced with `upload_song_file`.',
      inputSchema: z.strictObject({
        song_id: songId,
        part: z.enum(['cover', 'background']).describe('Which file of the song to remove.'),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ song_id, part }) => {
      await ctx.client.send('DELETE', `${ROUTES.songs}/${song_id}/${part}`);
      return `Removed the ${part} of song ${song_id}.`;
    }),
  );
}
