export interface WireRequest {
  method: string;
  /** Path and query on fakecrime.bio. */
  path: string;
  headers: Record<string, string>;
  /** Text is sent as it is. A form is sent as multipart, which the browser encodes. */
  body?: string | FormData;
  timeoutMs: number;
}

export interface WireResponse {
  status: number;
  headers: Record<string, string | undefined>;
  /** The address that answered, which differs from the one asked for after a redirect. */
  url: string;
  text: string;
}

/** Has one request made on fakecrime.bio and returns the answer. Tests put a fake in its place. */
export type Transport = (request: WireRequest) => Promise<WireResponse>;

/** A 403 that carries HTML comes from the edge in front of the site. The site itself answers JSON. */
export function isEdgeRefusal({ status, headers }: WireResponse): boolean {
  return status === 403 && Boolean(headers['content-type']?.includes('text/html'));
}
