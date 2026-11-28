// Server-side honeypot plumbing — node-runtime only (imports db +
// node:crypto; must NEVER be imported by middleware or edge code).
//
// Capture discipline (ported from RootWatch's honeypot service):
//  - Raw IPs are never stored — the same salted sha256 visitor hash as
//    analytics. Attacker-submitted bodies are capped at capture time;
//    uploaded file bytes are never persisted (name/size/sample only).
//  - Recording is fire-and-forget: a DB failure must never break or
//    delay the trap response.

import { createHash, randomBytes } from 'node:crypto';
import { db } from '@/db/client';
import { honeypotEvents } from '@/db/schema';
import { analyticsSalt, clientIp, visitorHash } from '@/lib/analytics';
import { forwardHoneypotEvent } from '@/lib/honeypot-forward';

export const BODY_CAP_BYTES = 8 * 1024;
export const BODY_READ_CAP_BYTES = 64 * 1024;

const SESSION_COOKIE = 'hp_sess';
const AUTH_COOKIE = 'hp_auth';
const TOKEN_RE = /^hp_[a-f0-9]{16,48}$/;

// --- Honeytokens ---------------------------------------------------------------
// Fake credentials planted only inside honeypot content. Derived
// deterministically from the deployment salt (no DB table needed): stable
// across restarts, different per deploy, and provably fake — if one is
// replayed at a fake login the attacker demonstrably read our bait file.

export interface HoneypotSeeds {
  wpDbUser: string;
  wpDbPass: string;
  wpAdminUser: string;
  wpEditorUser: string;
  envDbPass: string;
  envAwsKey: string;
  envAwsSecret: string;
  adminUser: string;
  adminPass: string;
  pmaUser: string;
  npmToken: string;
  pipToken: string;
  backupToken: string;
}

function honeypotSalt(): string {
  return process.env.HONEYPOT_SALT ?? analyticsSalt();
}

function seedPart(field: string, len: number): string {
  return createHash('sha256')
    .update(`hp-seed|${field}|${honeypotSalt()}`)
    .digest('hex')
    .slice(0, len);
}

let seedsCache: HoneypotSeeds | null = null;

export function honeypotSeeds(): HoneypotSeeds {
  if (seedsCache) return seedsCache;
  seedsCache = {
    wpDbUser: 'wp_svc_' + seedPart('wp-db-user', 6),
    wpDbPass: 'Wp_' + seedPart('wp-db-pass', 24),
    wpAdminUser: 'wpbackup_' + seedPart('wp-admin-user', 4),
    wpEditorUser: 'content_' + seedPart('wp-editor-user', 4),
    envDbPass: 'db_' + seedPart('env-db-pass', 28),
    envAwsKey: 'AKIA' + seedPart('aws-key', 16).toUpperCase(),
    envAwsSecret: seedPart('aws-secret', 40),
    adminUser: 'ops_' + seedPart('admin-user', 6),
    adminPass: 'Ops!' + seedPart('admin-pass', 20),
    pmaUser: 'pma_' + seedPart('pma-user', 6),
    npmToken: seedPart('npm-token', 36),
    pipToken: seedPart('pip-token', 24),
    backupToken: seedPart('backup-token', 16),
  };
  return seedsCache;
}

/** Returns the planted-credential field an attempt matched, if any. */
export function plantedCredMatch(
  username: string | undefined,
  password: string | undefined
): string | null {
  if (!username && !password) return null;
  const seeds = honeypotSeeds();
  const userFields: [string, string][] = [
    [seeds.wpAdminUser, 'wp_admin_user'],
    [seeds.wpEditorUser, 'wp_editor_user'],
    [seeds.wpDbUser, 'wp_db_user'],
    [seeds.adminUser, 'admin_user'],
    [seeds.pmaUser, 'pma_user'],
  ];
  for (const [u, label] of userFields) {
    if (u && username === u) return label;
  }
  const passFields: [string, string][] = [
    [seeds.wpDbPass, 'wp_db_pass'],
    [seeds.envDbPass, 'env_db_pass'],
    [seeds.adminPass, 'admin_pass'],
    [seeds.npmToken, 'npm_token'],
    [seeds.pipToken, 'pip_token'],
  ];
  for (const [p, label] of passFields) {
    if (password && password === p) return label;
  }
  return null;
}

// --- Cookies / session correlation ---------------------------------------------
// A scanner that keeps cookies gets one hp_sess token recorded on every
// event — cookieless probes correlate via ipHash + ua + day instead.

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.get('cookie');
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx < 0) continue;
    const k = part.slice(0, eqIdx).trim();
    const v = part.slice(eqIdx + 1).trim();
    if (k) {
      try {
        out[k] = decodeURIComponent(v);
      } catch {
        out[k] = v;
      }
    }
  }
  return out;
}

export function isAuthedSession(req: Request): boolean {
  return parseCookies(req)[AUTH_COOKIE] === '1';
}

/** Existing valid session token, or a freshly minted one to set. */
export function sessionToken(req: Request): { token: string; isNew: boolean } {
  const existing = parseCookies(req)[SESSION_COOKIE];
  if (existing && TOKEN_RE.test(existing)) return { token: existing, isNew: false };
  return { token: `hp_${randomBytes(16).toString('hex')}`, isNew: true };
}

export function sessionCookieHeaders(token: string, isNew: boolean, authed: boolean): string[] {
  const cookies: string[] = [];
  if (isNew) cookies.push(`${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax`);
  if (authed) cookies.push(`${AUTH_COOKIE}=1; Path=/; HttpOnly; SameSite=Lax`);
  return cookies;
}

// --- Header / body capture -------------------------------------------------------
// Bounded snapshot of request headers for scanner fingerprinting — nuclei
// tags, exotic Accept orderings, cookie jars. Capped at ~24 headers / 4KB
// so a hostile request can't inflate the row.

const HEADER_CAPTURE_MAX = 24;
const HEADER_CAPTURE_BYTES = 4096;

export function captureHeaders(req: Request): Record<string, string> | null {
  const out: Record<string, string> = {};
  let size = 0;
  let count = 0;
  req.headers.forEach((value, name) => {
    if (count >= HEADER_CAPTURE_MAX || size >= HEADER_CAPTURE_BYTES) return;
    const capped = value.slice(0, 512);
    out[name] = capped;
    size += name.length + capped.length;
    count += 1;
  });
  return count > 0 ? out : null;
}

export interface CapturedBody {
  bytesRead: number;
  truncated: boolean;
  /** UTF-8 sample when the body looks textual, else null. */
  textSample: string | null;
  /** Parsed fields for urlencoded/JSON bodies (bounded). */
  fields: Record<string, string> | null;
  /** multipart filename= values from the head of the body. */
  filenames: string[];
}

/** Reads the request stream once with a hard byte cap — we want a bounded
 *  sample plus parsed form fields, never a whole upload. */
export async function captureBody(req: Request): Promise<CapturedBody> {
  const empty: CapturedBody = {
    bytesRead: 0,
    truncated: false,
    textSample: null,
    fields: null,
    filenames: [],
  };
  if (!req.body) return empty;

  const chunks: Uint8Array[] = [];
  let bytesRead = 0;
  let sampleBytes = 0;
  let truncated = false;
  try {
    const reader = req.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      bytesRead += value.length;
      if (bytesRead > BODY_READ_CAP_BYTES) truncated = true;
      if (sampleBytes < BODY_CAP_BYTES) {
        const keep = Math.min(value.length, BODY_CAP_BYTES - sampleBytes);
        chunks.push(value.subarray(0, keep));
        sampleBytes += keep;
      }
      if (bytesRead > BODY_READ_CAP_BYTES) {
        await reader.cancel().catch(() => {});
        break;
      }
    }
  } catch {
    truncated = true;
  }

  const buf = new Uint8Array(sampleBytes);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }

  // Binary bodies get no text sample (NUL byte in the head = binary).
  const isText = !buf.subarray(0, Math.min(1024, buf.length)).includes(0);
  const textSample = isText && buf.length ? new TextDecoder().decode(buf) : null;

  const filenames = new Set<string>();
  if (textSample) {
    const head = textSample.slice(0, 4096);
    const nameRe = /filename="([^"]{1,200})"/g;
    let m: RegExpExecArray | null;
    while ((m = nameRe.exec(head)) !== null) filenames.add(m[1]);
  }

  const fields = parseFields(req.headers.get('content-type') ?? '', textSample);
  return {
    bytesRead,
    truncated,
    textSample,
    fields,
    filenames: Array.from(filenames).slice(0, 10),
  };
}

function parseFields(contentType: string, sample: string | null): Record<string, string> | null {
  if (!sample) return null;
  if (contentType.includes('application/x-www-form-urlencoded')) {
    const out: Record<string, string> = {};
    try {
      const params = new URLSearchParams(sample.slice(0, BODY_CAP_BYTES));
      let n = 0;
      for (const [k, v] of params) {
        if (n >= 64) break;
        out[k.slice(0, 100)] = v.slice(0, 512);
        n += 1;
      }
    } catch {
      return null;
    }
    return Object.keys(out).length ? out : null;
  }
  if (contentType.includes('application/json')) {
    try {
      const parsed = JSON.parse(sample.slice(0, BODY_CAP_BYTES)) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const out: Record<string, string> = {};
        let n = 0;
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (n >= 64) break;
          out[k.slice(0, 100)] = String(v ?? '').slice(0, 512);
          n += 1;
        }
        return Object.keys(out).length ? out : null;
      }
    } catch {
      return null;
    }
  }
  return null;
}

// --- Event recording -------------------------------------------------------------

export type HoneypotAction = 'view' | 'login' | 'upload' | 'submit' | 'bait' | 'scan';

export interface HoneypotEventInput {
  action: HoneypotAction;
  surface: 'wordpress' | 'admin' | 'secrets';
  status?: number;
  body?: string | null;
  meta?: Record<string, unknown>;
}

/** Fire-and-forget insert — a broken ledger must never break the trap.
 *  `session` is the hp_sess token resolved once for the request (same
 *  value the response cookie carries) so events correlate correctly. */
export function recordHoneypotEvent(
  req: Request,
  session: string,
  path: string,
  ev: HoneypotEventInput
): void {
  void (async () => {
    const url = new URL(req.url);
    const ua = (req.headers.get('user-agent') ?? '').slice(0, 300) || null;
    // Raw observed IP — only ever hashed for local storage; the forwarder
    // sends it verbatim to rootwatch (server-side, hashed on arrival)
    // without persisting it here.
    const ip = clientIp(req);
    const headers = captureHeaders(req);
    try {
      const ipHash = await visitorHash(
        ip,
        ua ?? '',
        new Date().toISOString().slice(0, 10),
        analyticsSalt()
      ).catch(() => null);
      await db.insert(honeypotEvents).values({
        session: session.slice(0, 64),
        surface: ev.surface,
        action: ev.action,
        method: req.method.slice(0, 10),
        path: path.slice(0, 300),
        query: url.search ? url.search.slice(1).slice(0, 2048) : null,
        status: ev.status ?? null,
        ipHash,
        ua,
        host: req.headers.get('host')?.slice(0, 100) ?? null,
        headers,
        body: ev.body ? ev.body.slice(0, BODY_CAP_BYTES) : null,
        meta: ev.meta ?? null,
      });
    } catch (e) {
      console.error('[honeypot] event insert failed:', e);
    }
    // Federation: report the event to rootwatch. Fire-and-forget — the
    // local row above is the source of truth and this never throws.
    forwardHoneypotEvent({
      path,
      query: url.search ? url.search.slice(1) : null,
      ip: ip === 'unknown' ? null : ip,
      ua,
      method: req.method,
      surface: ev.surface,
      action: ev.action,
      status: ev.status ?? null,
      body: ev.body,
      headers,
      meta: { session: session.slice(0, 64), ...ev.meta },
    });
  })();
}

/** Restrict post-login redirects to same-origin paths — no open redirects. */
export function safeRedirectTarget(raw: unknown, fallback: string): string {
  const s = typeof raw === 'string' ? raw : '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  return fallback;
}
