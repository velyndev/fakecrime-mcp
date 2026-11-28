import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { FakecrimeClient } from '../fakecrime/client.js';
import { ApiError } from '../fakecrime/errors.js';
import { OPTIONS_SNAPSHOT } from '../fakecrime/reference.js';
import type { ItemId } from '../fakecrime/types.js';

export interface ToolContext {
  client: FakecrimeClient;
  /**
   * Whether tools may read files by path. True on stdio, where the server runs on the caller's
   * machine. False over HTTP, where a path would name a file on the server's disk instead.
   */
  allowLocalFiles: boolean;
}

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };

export const CREATE: ToolAnnotations = {
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: true,
};

// Updates, replacements, hides, reorders and removals alike: each discards what was there, and
// repeating one changes nothing further.
export const OVERWRITE: ToolAnnotations = {
  destructiveHint: true,
  idempotentHint: true,
  openWorldHint: true,
};

export const PLAN_NOTE =
  "The site rejects a setting that the account's plan does not include and says why.";

// Every tool takes a strict object, so a misspelled argument is an error instead of being
// dropped. A tool without arguments needs the empty one to get the same check.
export const NO_ARGUMENTS = z.strictObject({});

// An id is placed in the request path, so a string id may only hold characters that cannot lead
// to another route.
export const itemId = z.union([z.number().int(), z.string().regex(/^[\w-]+$/)]);

export function idOf(item: string, section: string) {
  return itemId.describe(`Id of the ${item}, from the ${section} section of \`get_bio\`.`);
}

const MAX_INLINE_VALUES = 6;

export const text = (about: string) => z.string().describe(about);
export const toggle = (about: string) => z.boolean().describe(about);
export const number = (about: string) => z.number().describe(about);
export const color = (about: string) => text(`${about} Hex color in the form #rrggbb.`);

/**
 * A field that takes one of the values `get_options` lists under `key`. It stays a plain string
 * because the site adds choices over time and decides which ones an account may use.
 */
export function choice(key: string, about: string) {
  const values = OPTIONS_SNAPSHOT[key];
  const inline = values && values.length <= MAX_INLINE_VALUES ? ` (${values.join(', ')})` : '';
  return text(`${about} One of the \`${key}\` values from \`get_options\`${inline}.`);
}

/** Returns the names of the fields a call changes, and fails a call that changes nothing. */
export function requireChanges(changes: Record<string, unknown>, what = 'field'): string[] {
  const fields = Object.keys(changes);
  if (fields.length === 0) throw new Error(`Nothing to change. Pass at least one ${what}.`);
  return fields;
}

/** The site keeps numeric settings as strings ("80") and takes them in that form. */
export function asStored(changes: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(changes).map(([name, value]) => [
      name,
      typeof value === 'number' ? String(value) : value,
    ]),
  );
}

/** The item of a list with the given id. An unknown id fails here, before anything is written. */
export function itemOf<T extends { id: ItemId }>(
  items: readonly T[],
  id: ItemId,
  section: string,
): T {
  const item = items.find((candidate) => String(candidate.id) === String(id));
  if (!item) {
    throw new Error(
      `There is no item with id ${id} in ${section}. ` +
        `The ${section} section of \`get_bio\` lists the current ids.`,
    );
  }
  return item;
}

/** The id that is in `after` and was not in `before`, when there is exactly one such id. */
export function newId(
  before: readonly { id: ItemId }[],
  after: readonly { id: ItemId }[],
): ItemId | undefined {
  const known = new Set(before.map(({ id }) => String(id)));
  const added = after.filter(({ id }) => !known.has(String(id)));
  return added.length === 1 ? added[0]?.id : undefined;
}

/**
 * Runs `create` and returns the id of the item it made in a list of the bio, or undefined when
 * that cannot be told. The site answers a create without an id, so the list is read before and
 * after.
 */
export async function createdId(
  ctx: ToolContext,
  list: 'links' | 'showcases' | 'tags' | 'songs' | 'aliases',
  create: () => Promise<unknown>,
): Promise<ItemId | undefined> {
  const before = (await ctx.client.bio())[list];
  await create();
  // A read that fails here must not turn a finished create into an error. The model would make
  // the item a second time.
  const after = await ctx.client.bio().then(
    (bio) => bio[list],
    () => [],
  );
  return newId(before, after);
}

export async function patch(
  ctx: ToolContext,
  path: string,
  changes: Record<string, unknown>,
  what?: string,
): Promise<string> {
  const fields = requireChanges(changes, what);
  await ctx.client.send('PATCH', path, { json: asStored(changes) });
  return `Updated ${fields.join(', ')}.`;
}

/**
 * Wraps a tool handler so it can return plain data and throw.
 *
 * The return value becomes the text result: a string as is, anything else as indented JSON, and
 * nothing at all as "Done.". A thrown error becomes an `isError` result the model can relay.
 */
export function tool<Args extends unknown[]>(handler: (...args: Args) => unknown) {
  return async (...args: Args): Promise<CallToolResult> => {
    try {
      return { content: [{ type: 'text', text: render(await handler(...args)) }] };
    } catch (error) {
      return { content: [{ type: 'text', text: describeError(error) }], isError: true };
    }
  };
}

function render(value: unknown): string {
  if (value === undefined) return 'Done.';
  return typeof value === 'string' ? value : JSON.stringify(value, null, 2);
}

/**
 * Words an error for the model, with the site's own message kept as it is. The site answers a
 * value it does not take with HTTP 422 and never says which field it means, so that is said here
 * in its place. A tool that saved one part before another failed adds a `note` on which part the
 * error concerns.
 */
export function describeError(error: unknown, note?: string): string {
  const parts = [error instanceof Error ? error.message : String(error)];
  if (error instanceof ApiError) {
    parts[0] = `fakecrime.bio rejected the request (${error.code}): ${error.message}`;
    if (error.status === 422) parts.push('The site does not say which field this is about.');
  }
  if (note) parts.push(note);
  return parts.join(' ');
}
