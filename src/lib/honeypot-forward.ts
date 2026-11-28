// Rootwatch federation forwarder — node-runtime only (env + fetch;
// must NEVER be imported by middleware or edge code).
//
//   POST {HONEYPOT_FORWARD_URL}/api/v1/external-honeypot/events
//   Authorization: Bearer <HONEYPOT_FORWARD_TOKEN>   (rw_ write-scope)
//
// Disabled unless BOTH env vars are set. Never throws, never blocks the
// trap, no retries — the local honeypot_events row stays the source of
// truth, and a rootwatch outage can never delay or break a probe
// response. Field caps below mirror the endpoint's strict schema so a
// malformed event is dropped client-side instead of bouncing with a 400.

const SOURCE_APP = 'modelright';

const PATH_CAP = 1024;
const QUERY_CAP = 2048;
const UA_CAP = 300;
const METHOD_CAP = 16;
const SURFACE_CAP = 64;
const BODY_CAP = 8 * 1024;
const HEADER_MAX_ENTRIES = 24;
const HEADER_MAX_BYTES = 4096;
const META_CAP = 16 * 1024;
const DEFAULT_TIMEOUT_MS = 3000;

export type ForwardAction =
  | 'view'
  | 'login'
  | 'upload'
  | 'submit'
  | 'download'
  | 'bait'
  | 'scan';

export interface ForwardHoneypotInput {
  /** Path only — pass the query separately (it has its own cap). */
  path: string;
  query?: string | null;
  /** RAW observed IP — rootwatch hashes centrally so events join across
   *  apps; never send the app-local visitor/ip hash, and never persist
   *  the raw value here either. Omit when unavailable. */
  ip?: string | null;
  ua?: string | null;
  method?: string | null;
  surface?: string | null;
  action?: ForwardAction | null;
  status?: number | null;
  body?: unknown;
  headers?: Record<string, string> | null;
  meta?: Record<string, unknown> | null;
  /** epoch-ms or ISO string; defaults to now server-side. */
  ts?: number | string;
}

function timeoutMs(): number {
  const raw = Number(process.env.HONEYPOT_FORWARD_TIMEOUT_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TIMEOUT_MS;
}

/** Re-cap a header snapshot to the endpoint's ≤24 entries / ≤4KB budget. */
function capHeaders(
  headers: Record<string, string> | null | undefined
): Record<string, string> | null {
  if (!headers) return null;
  const out: Record<string, string> = {};
  let size = 0;
  let count = 0;
  for (const [k, v] of Object.entries(headers)) {
    if (count >= HEADER_MAX_ENTRIES || size >= HEADER_MAX_BYTES) break;
    out[k] = String(v).slice(0, 512);
    size += k.length + out[k].length;
    count += 1;
  }
  return count > 0 ? out : null;
}

function capMeta(
  meta: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!meta) return null;
  try {
    return JSON.stringify(meta).length <= META_CAP ? meta : null;
  } catch {
    return null;
  }
}

export function forwardHoneypotEvent(input: ForwardHoneypotInput): void {
  try {
    const base = process.env.HONEYPOT_FORWARD_URL;
    const token = process.env.HONEYPOT_FORWARD_TOKEN;
    if (!base || !token) return; // disabled by default — no-op

    const url = base.replace(/\/+$/, '') + '/api/v1/external-honeypot/events';

    const event: Record<string, unknown> = {
      sourceApp: SOURCE_APP,
      path: input.path.slice(0, PATH_CAP),
    };
    if (input.query) event.query = input.query.slice(0, QUERY_CAP);
    if (input.ip) event.ip = input.ip;
    if (input.ua) event.ua = input.ua.slice(0, UA_CAP);
    if (input.method) event.method = input.method.slice(0, METHOD_CAP);
    if (input.surface) event.surface = input.surface.slice(0, SURFACE_CAP);
    if (input.action) event.action = input.action;
    if (
      typeof input.status === 'number' &&
      input.status >= 100 &&
      input.status <= 599
    )
      event.status = Math.floor(input.status);
    if (input.body != null) event.body = String(input.body).slice(0, BODY_CAP);
    const headers = capHeaders(input.headers);
    if (headers) event.headers = headers;
    const meta = capMeta(input.meta);
    if (meta) event.meta = meta;
    if (input.ts != null) event.ts = input.ts;

    void fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(event),
      signal: AbortSignal.timeout(timeoutMs()),
    }).catch(() => {});
  } catch {
    // Forwarding must never affect the trap — swallow everything.
  }
}
