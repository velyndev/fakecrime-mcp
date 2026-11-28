import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { LayoutError } from '../fakecrime/errors.js';
import { findProp } from '../fakecrime/flight.js';
import { describeSource } from '../files.js';
import { uploadFile } from './assets.js';
import {
  choice,
  color,
  CREATE,
  itemId,
  NO_ARGUMENTS,
  OVERWRITE,
  patch,
  READ_ONLY,
  text,
  toggle,
  tool,
  type ToolContext,
} from './shared.js';

const CONFIG_PAGE = '/imagehost/configuration';
const GALLERY_PAGE = '/imagehost/gallery';
const UPLOAD_FIELDS = ['id', 'name', 'url', 'preview', 'mime_type', 'size', 'created_at'];

const SETTINGS = z
  .strictObject({
    domain: choice('imagehost_domain', 'Domain of the upload links.'),
    sub_domain: text('Subdomain placed in front of the domain in upload links.'),
    directory: text('Path segment placed in front of the file name in upload links.'),
    file_name_length: z
      .number()
      .int()
      .describe('Length of the file name the image host gives an upload.'),
    file_name_extension: toggle('Whether upload links end in the file extension.'),
    file_name_emoji: toggle('Whether the file names of uploads are made of emoji.'),
    anonymous: toggle('Whether uploads are made anonymously.'),
    embed: toggle('Whether an upload link shows a link preview.'),
    site_name: text('Site name in the link preview.'),
    site_name_url: text('Address the site name leads to.'),
    author: text('Author name in the link preview.'),
    author_url: text('Address the author name leads to.'),
    title: text('Title of the link preview.'),
    description: text('Description in the link preview.'),
    timestamp: toggle('Whether the link preview shows the upload time.'),
    embed_color: color('Accent color of the link preview.'),
    random_embed_color: toggle(
      'Whether each upload gets a random accent color in place of `embed_color`.',
    ),
    discord_webhook: z
      .string()
      .nullable()
      .describe(
        'Discord webhook URL of the image host, or null to remove it. It is a secret: ' +
          '`get_imagehost_config` reports only whether one is set.',
      ),
  })
  .partial();

function isConfig(value: unknown): value is Record<string, unknown> {
  return (
    value !== null && typeof value === 'object' && 'domain' in value && 'file_name_length' in value
  );
}

// Only the settings this server can change are returned. The page object may carry more than
// those, and the webhook URL lets anyone who holds it post to the user's Discord channel.
function withoutSecrets(config: Record<string, unknown>) {
  const shown = Object.keys(SETTINGS.shape).filter(
    (field) => field !== 'discord_webhook' && field in config,
  );
  return {
    ...Object.fromEntries(shown.map((field) => [field, config[field]])),
    discord_webhook_set: Boolean(config.discord_webhook),
  };
}

export function registerImagehostTools(server: McpServer, ctx: ToolContext): void {
  server.registerTool(
    'get_imagehost_config',
    {
      title: 'Get image host settings',
      description:
        "Read the settings of the signed-in user's fakecrime.bio image host, a file host that " +
        'gives each upload a short link with a customizable link preview. Numbers are returned ' +
        'as strings, and `discord_webhook_set` tells whether a Discord webhook is configured.',
      inputSchema: NO_ARGUMENTS,
      annotations: READ_ONLY,
    },
    tool(async () => {
      const config = findProp(await ctx.client.page(CONFIG_PAGE), 'defaults', isConfig);
      if (!config) throw new LayoutError(CONFIG_PAGE, 'defaults');
      return withoutSecrets(config);
    }),
  );

  server.registerTool(
    'update_imagehost_config',
    {
      title: 'Update image host settings',
      description:
        "Change the settings of the signed-in user's fakecrime.bio image host: the address of " +
        'upload links, their file names and their link preview. Only the fields given are ' +
        'changed. `get_imagehost_config` returns the current values.',
      inputSchema: SETTINGS,
      annotations: OVERWRITE,
    },
    tool((changes) => patch(ctx, '/api/imagehost/configuration', changes)),
  );

  server.registerTool(
    'upload_to_imagehost',
    {
      title: 'Upload to image host',
      description:
        "Upload an image or video to the signed-in user's fakecrime.bio image host and return " +
        "its public link. Every upload is stored as a new file and counts against the account's " +
        'storage (250 MB on a free account, 1 GB with premium).',
      inputSchema: z.strictObject({
        source: text(`The image or video to upload. ${describeSource(ctx.allowLocalFiles)}`),
      }),
      annotations: CREATE,
    },
    tool(async ({ source }) => {
      const url = await uploadFile(ctx, '/api/imagehost/upload', source, 'imageOrVideo');
      if (url !== undefined) return { url };
      return 'Uploaded, but the site did not report the link. `list_imagehost_uploads` has it.';
    }),
  );

  server.registerTool(
    'list_imagehost_uploads',
    {
      title: 'List image host uploads',
      description:
        "List the uploads in the gallery of the signed-in user's fakecrime.bio image host, " +
        'newest first, as the gallery page carries them. Each one has its `id`, which ' +
        '`delete_imagehost_upload` takes, its file name, its link, a preview link, its type, ' +
        'its size and the time it was uploaded.',
      inputSchema: NO_ARGUMENTS,
      annotations: READ_ONLY,
    },
    tool(async () => {
      const uploads = findProp(await ctx.client.page(GALLERY_PAGE), 'uploads', Array.isArray);
      if (!uploads) throw new LayoutError(GALLERY_PAGE, 'uploads');
      // As with the settings, only what is listed here is passed on.
      return uploads.map((upload) =>
        Object.fromEntries(UPLOAD_FIELDS.map((field) => [field, upload[field]])),
      );
    }),
  );

  server.registerTool(
    'delete_imagehost_upload',
    {
      title: 'Delete image host upload',
      description:
        "Delete one upload from the signed-in user's fakecrime.bio image host. The file is " +
        'gone for good and its link stops working.',
      inputSchema: z.strictObject({
        id: itemId.describe('Id of the upload, from `list_imagehost_uploads`.'),
      }),
      annotations: OVERWRITE,
    },
    tool(async ({ id }) => {
      await ctx.client.send('DELETE', `/api/imagehost/gallery/${id}`);
      return `Deleted upload ${id}.`;
    }),
  );
}
