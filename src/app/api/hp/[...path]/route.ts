// Honeypot trap handler (port of RootWatch's honeypot router). middleware.ts
// rewrites every path claimed by matchHoneypotPath() here — the trap serves
// believable fake applications (wp-admin, .env, phpinfo, phpMyAdmin, a
// generic admin console) and records everything the visitor does into
// honeypot_events. Nothing here executes, reads real data, or authenticates
// for real: "Log in" always succeeds, uploads are metadata-only.
//
// HARD invariants:
//  - Only paths matchHoneypotPath() claims get theatre — anything else
//    (e.g. a direct hit on /api/hp/models) is a plain 404.
//  - Fail-safe: an internal error returns 404, never a 500.

import {
  matchHoneypotPath,
  safeDecode,
  wpPathClass,
  type SecretsKind,
  type TrapMatch,
} from '@/lib/honeypot';
import {
  adminLoginPage,
  adminPage,
  backupSqlFile,
  envFile,
  errorLogFile,
  gitConfigFile,
  npmrcFile,
  phpinfoPage,
  pipConfFile,
  pluginEndpointJson,
  pluginReadme,
  pmaLoginPage,
  pmaMainPage,
  themeStyle,
  wpAdminPage,
  wpConfigSource,
  wpJsonUsers,
  wpLicenseTxt,
  wpLoginPage,
  wpReadmeHtml,
  xmlrpcResponse,
} from '@/lib/honeypot-pages';
import {
  captureBody,
  honeypotSeeds,
  isAuthedSession,
  plantedCredMatch,
  recordHoneypotEvent,
  safeRedirectTarget,
  sessionCookieHeaders,
  sessionToken,
  type CapturedBody,
} from '@/lib/honeypot-server';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp } from '@/lib/analytics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const PHP_HEADER = 'PHP/8.2.15';

const EMPTY_BODY: CapturedBody = {
  bytesRead: 0,
  truncated: false,
  textSample: null,
  fields: null,
  filenames: [],
};

interface Ctx {
  req: Request;
  path: string;
  session: { token: string; isNew: boolean };
  authed: boolean;
  body: CapturedBody;
}

// --- response helpers ----------------------------------------------------------

function respond(
  ctx: Ctx,
  status: number,
  type: string,
  payload: string,
  opts: { php?: boolean; authed?: boolean; extraCookies?: string[] } = {}
): Response {
  const headers = new Headers({ 'content-type': type, 'cache-control': 'no-store' });
  if (opts.php) headers.set('x-powered-by', PHP_HEADER);
  const cookies = sessionCookieHeaders(
    ctx.session.token,
    ctx.session.isNew,
    opts.authed ?? false
  );
  for (const c of cookies) headers.append('set-cookie', c);
  for (const c of opts.extraCookies ?? []) headers.append('set-cookie', c);
  return new Response(payload, { status, headers });
}

function html(ctx: Ctx, page: string, status = 200, php = false, authed = false): Response {
  return respond(ctx, status, 'text/html; charset=utf-8', page, { php, authed });
}

function redirect(ctx: Ctx, location: string, authed = false): Response {
  const headers = new Headers({ location, 'cache-control': 'no-store' });
  for (const c of sessionCookieHeaders(ctx.session.token, ctx.session.isNew, authed)) {
    headers.append('set-cookie', c);
  }
  return new Response(null, { status: 302, headers });
}

// --- wordpress -------------------------------------------------------------------

async function handleWpLogin(ctx: Ctx): Promise<Response> {
  const { req, path, body } = ctx;
  if (req.method === 'GET' || req.method === 'HEAD') {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'view',
      surface: 'wordpress',
      status: 200,
    });
    return respond(ctx, 200, 'text/html; charset=utf-8', wpLoginPage(), {
      php: true,
      extraCookies: ['wordpress_test_cookie=WP%20Cookie%20check; path=/'],
    });
  }
  const fields = body.fields ?? {};
  const username = fields.log;
  const password = fields.pwd;
  const planted = plantedCredMatch(username, password);
  recordHoneypotEvent(req, ctx.session.token, path, {
    action: 'login',
    surface: 'wordpress',
    status: 302,
    body: body.textSample,
    meta: {
      fields,
      username,
      planted: planted !== null,
      plantedField: planted,
    },
  });
  // "Log in" always succeeds — real WP behaviour a scanner expects.
  return redirect(ctx, safeRedirectTarget(fields.redirect_to, '/wp-admin/'), true);
}

async function handleWordpress(ctx: Ctx): Promise<Response> {
  const { req, path, body } = ctx;
  const seeds = honeypotSeeds();
  const lower = safeDecode(path).toLowerCase();
  const wpClass = wpPathClass(lower);

  if (wpClass === 'xmlrpc') {
    // Attackers POST raw XML — content-type varies.
    const xmlText =
      body.textSample ??
      (body.fields
        ? Object.entries(body.fields)
            .map(([k, v]) => `${k}=${v}`)
            .join(' ')
        : null);
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'submit',
      surface: 'wordpress',
      status: 200,
      body: xmlText,
      meta: { xmlrpc: true },
    });
    return respond(ctx, 200, 'application/xml', xmlrpcResponse(xmlText ?? ''), { php: true });
  }

  if (wpClass === 'wp-json') {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'view',
      surface: 'wordpress',
      status: 200,
    });
    if (lower.includes('/wp/v2/users')) {
      return respond(ctx, 200, 'application/json', wpJsonUsers(seeds), { php: true });
    }
    return respond(
      ctx,
      200,
      'application/json',
      JSON.stringify({
        name: 'WP Site',
        description: 'Just another WordPress site',
        url: 'https://example.com',
        gmt_offset: '0',
      }),
      { php: true }
    );
  }

  if (wpClass === 'wp-login') {
    return handleWpLogin(ctx);
  }

  // admin-ajax.php is THE auth-bypass surface — real WP exposes it without
  // a session, so the trap must too. Unknown actions die with `0` exactly
  // like wp-admin/admin-ajax.php; heartbeat returns a plausible JSON.
  if (/admin-ajax\.php$/.test(lower)) {
    const action = ctx.body.fields?.action ?? '';
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'submit',
      surface: 'wordpress',
      status: 200,
      body: body.textSample,
      meta: { ajaxAction: action || null },
    });
    if (action === 'heartbeat') {
      return respond(ctx, 200, 'application/json', JSON.stringify({ success: true, 'wp-auth-check': true }), { php: true });
    }
    return respond(ctx, 200, 'text/plain', '0', { php: true });
  }

  if (wpClass === 'wp-admin') {
    // Real WordPress redirects unauthenticated /wp-admin to wp-login.php.
    if (!ctx.authed) {
      recordHoneypotEvent(req, ctx.session.token, path, {
        action: 'scan',
        surface: 'wordpress',
        status: 302,
        meta: { unauthenticated: true },
      });
      return redirect(
        ctx,
        '/wp-login.php?redirect_to=' + encodeURIComponent(path)
      );
    }
    // Non-form bodies at authed wp-admin paths are uploads — metadata and
    // a bounded sample only, never the bytes.
    if (body.bytesRead > 0 && !body.fields) {
      recordHoneypotEvent(req, ctx.session.token, path, {
        action: 'upload',
        surface: 'wordpress',
        status: 302,
        body: body.textSample,
        meta: {
          filenames: body.filenames,
          bytesRead: body.bytesRead,
          truncated: body.truncated,
          contentType: req.headers.get('content-type'),
        },
      });
      return redirect(ctx, '/wp-admin/upload.php', true);
    }
    if (req.method === 'POST') {
      recordHoneypotEvent(req, ctx.session.token, path, {
        action: 'submit',
        surface: 'wordpress',
        status: 302,
        body: body.textSample,
        meta: { fields: body.fields },
      });
      let back = '/wp-admin/';
      try {
        const ref = req.headers.get('referer');
        if (ref) back = new URL(ref).pathname;
      } catch {
        // Malformed referer — keep the wp-admin fallback.
      }
      return redirect(ctx, safeRedirectTarget(back, '/wp-admin/'), true);
    }
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'view',
      surface: 'wordpress',
      status: 200,
    });
    return html(ctx, wpAdminPage(lower.replace(/^[\/][\w-]+(?=\/wp-)/, ''), seeds), 200, true, true);
  }

  // Fingerprint bait before the bare 404 — scanners version-check plugins/
  // themes via readme.txt/style.css and hit plugin .php endpoints directly.
  if (/(^|\/)readme\.html$/.test(lower)) {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'bait',
      surface: 'wordpress',
      status: 200,
    });
    return html(ctx, wpReadmeHtml(), 200, true);
  }
  if (/(^|\/)license\.txt$/.test(lower)) {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'bait',
      surface: 'wordpress',
      status: 200,
    });
    return respond(ctx, 200, 'text/plain', wpLicenseTxt(), { php: true });
  }
  const fp = lower.match(/(?:^|\/)wp-content\/(plugins|themes)\/([\w][\w.-]{0,80})\/([\w.~\/-]{1,200})$/);
  if (fp) {
    const [, kind, slug, tail] = fp;
    const file = tail.split('/').pop() ?? tail;
    const base = file.toLowerCase();
    let baitBody: string | null = null;
    let baitType = 'text/plain';
    if (kind === 'plugins' && /^(readme|changelog)\.(txt|md)$/i.test(base)) {
      baitBody = pluginReadme(slug);
    } else if (kind === 'themes' && base === 'style.css') {
      baitBody = themeStyle(slug);
      baitType = 'text/css';
    } else if (/\.php$/i.test(base)) {
      baitBody = pluginEndpointJson(slug);
      baitType = 'application/json';
    }
    if (baitBody != null) {
      recordHoneypotEvent(req, ctx.session.token, path, {
        action: 'bait',
        surface: 'wordpress',
        status: 200,
        meta: { fingerprint: `${kind}/${slug}/${file}` },
      });
      return respond(ctx, 200, baitType, baitBody, { php: true });
    }
  }

  // wp-content / wp-includes / misc wp-*.php — fingerprint probes get a
  // plausible bare 404, still recorded.
  recordHoneypotEvent(req, ctx.session.token, path, {
    action: 'scan',
    surface: 'wordpress',
    status: 404,
  });
  return respond(ctx, 404, 'text/plain', 'Not Found\n', { php: true });
}

// --- secrets / files ---------------------------------------------------------------

function handleSecrets(ctx: Ctx, kind: SecretsKind): Response {
  const { req, path } = ctx;
  const seeds = honeypotSeeds();
  const lower = safeDecode(path).toLowerCase();
  let status = 200;
  const finish = (res: Response): Response => {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'bait',
      surface: 'secrets',
      status,
    });
    return res;
  };

  switch (kind) {
    case 'env':
      return finish(respond(ctx, 200, 'text/plain', envFile(seeds)));
    case 'npmrc':
      return finish(respond(ctx, 200, 'text/plain', npmrcFile(seeds)));
    case 'pipconf':
      return finish(respond(ctx, 200, 'text/plain', pipConfFile(seeds)));
    case 'backup_sql': {
      const headers = new Headers({ 'content-type': 'application/sql', 'cache-control': 'no-store' });
      headers.set('content-disposition', 'attachment; filename="backup.sql"');
      for (const c of sessionCookieHeaders(ctx.session.token, ctx.session.isNew, false)) {
        headers.append('set-cookie', c);
      }
      return finish(new Response(backupSqlFile(seeds), { status: 200, headers }));
    }
    case 'git':
      return finish(
        respond(
          ctx,
          200,
          'text/plain',
          lower.endsWith('/head')
            ? 'ref: refs/heads/main\n'
            : lower.endsWith('gitignore')
              ? 'node_modules/\n.env\n/dist\n*.log\n'
              : lower.endsWith('/index')
                ? 'DIRC\u0000\u0000\u0000\u0002\u0000\u0000\u0000\u0005\n'
                : gitConfigFile()
        )
      );
    case 'phpinfo':
      return finish(html(ctx, phpinfoPage(), 200, true));
    case 'error_log':
      return finish(respond(ctx, 200, 'text/plain', errorLogFile()));
    case 'wp_config_src':
      return finish(respond(ctx, 200, 'text/plain', wpConfigSource(seeds), { php: true }));
    case 'secrets_403':
      status = 403;
      return finish(
        html(
          ctx,
          '<html><head><title>403 Forbidden</title></head><body><center><h1>403 Forbidden</h1></center><hr><center>nginx/1.24.0</center></body></html>',
          403
        )
      );
  }
}

// --- generic admin console / phpMyAdmin ---------------------------------------------

async function handleAdmin(ctx: Ctx): Promise<Response> {
  const { req, path, body } = ctx;
  const seeds = honeypotSeeds();
  const lower = safeDecode(path).toLowerCase();
  const isPma =
    lower.startsWith('/phpmyadmin') ||
    lower.startsWith('/pma') ||
    lower.startsWith('/myadmin') ||
    lower.startsWith('/adminer') ||
    lower.startsWith('/dbadmin') ||
    lower.startsWith('/sqladmin') ||
    lower.startsWith('/websql');

  const loginPaths = new Set([
    '/administrator',
    '/administrator/',
    '/admin/config',
    '/admin/setup',
    '/admin/login',
    '/debug',
    '/phpmyadmin',
    '/phpmyadmin/',
    '/phpmyadmin/index.php',
    '/adminer.php',
    '/pma',
    '/myadmin',
    '/websql',
    '/dbadmin',
    '/sqladmin',
  ]);

  if (isPma) {
    if (req.method === 'POST') {
      const fields = body.fields ?? {};
      const username = fields.pma_username ?? fields.username;
      const password = fields.pma_password ?? fields.password;
      const planted = plantedCredMatch(username, password);
      recordHoneypotEvent(req, ctx.session.token, path, {
        action: 'login',
        surface: 'admin',
        status: 302,
        body: body.textSample,
        meta: { fields, username, planted: planted !== null, plantedField: planted, tool: 'phpmyadmin' },
      });
      return redirect(ctx, '/phpmyadmin/index.php', true);
    }
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'view',
      surface: 'admin',
      status: 200,
      meta: { tool: 'phpmyadmin', authed: ctx.authed },
    });
    if (ctx.authed) {
      return html(ctx, pmaMainPage(seeds), 200, true, true);
    }
    return html(ctx, pmaLoginPage(), 200, true);
  }

  // Generic admin console: login wall on the entry paths; interior pages
  // (users/files/database/settings/logs) require the post-login cookie —
  // matching how a real panel behaves.
  if (loginPaths.has(lower) || (!ctx.authed && req.method === 'GET')) {
    if (req.method === 'POST') {
      const fields = body.fields ?? {};
      const username = fields.username ?? fields.user ?? fields.log;
      const password = fields.password ?? fields.pass ?? fields.pwd;
      const planted = plantedCredMatch(username, password);
      recordHoneypotEvent(req, ctx.session.token, path, {
        action: 'login',
        surface: 'admin',
        status: 302,
        body: body.textSample,
        meta: { fields, username, planted: planted !== null, plantedField: planted },
      });
      return redirect(ctx, '/administrator/', true);
    }
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'view',
      surface: 'admin',
      status: 200,
    });
    return html(ctx, adminLoginPage());
  }

  if (!ctx.authed) {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'scan',
      surface: 'admin',
      status: 302,
      meta: { unauthenticated: true },
    });
    return redirect(ctx, '/administrator');
  }

  if (body.bytesRead > 0 && !body.fields && req.method !== 'GET') {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'upload',
      surface: 'admin',
      status: 302,
      body: body.textSample,
      meta: {
        filenames: body.filenames,
        bytesRead: body.bytesRead,
        truncated: body.truncated,
        contentType: req.headers.get('content-type'),
      },
    });
    return redirect(ctx, '/administrator/files', true);
  }

  if (req.method === 'POST') {
    recordHoneypotEvent(req, ctx.session.token, path, {
      action: 'submit',
      surface: 'admin',
      status: 302,
      body: body.textSample,
      meta: { fields: body.fields },
    });
    return redirect(ctx, lower, true);
  }

  recordHoneypotEvent(req, ctx.session.token, path, {
    action: 'view',
    surface: 'admin',
    status: 200,
  });
  return html(ctx, adminPage(lower, seeds), 200, false, true);
}

// --- entrypoint -------------------------------------------------------------------------

async function handle(req: Request, path: string): Promise<Response> {
  try {
    // Bounds trap-path work per IP before any DB-side recording — nothing
    // else stood between a scripted flood and Postgres. ~120 requests per
    // 5min sustained, 120 burst.
    const { allowed, retryAfterSeconds } = checkRateLimit(`hp:${clientIp(req)}`, {
      capacity: 120,
      refillRate: 0.4,
    });
    if (!allowed) {
      return new Response('Too Many Requests\n', {
        status: 429,
        headers: { 'retry-after': String(retryAfterSeconds) },
      });
    }

    const match: TrapMatch | null = matchHoneypotPath(path);
    if (!match) {
      // Never claim an unlisted path — even hit directly at /api/hp/*.
      return new Response('Not Found\n', { status: 404 });
    }

    const session = sessionToken(req);
    const authed = isAuthedSession(req);
    const body =
      req.method === 'GET' || req.method === 'HEAD' ? EMPTY_BODY : await captureBody(req);
    const ctx: Ctx = { req, path: safeDecode(path), session, authed, body };

    if (match.surface === 'secrets') {
      return handleSecrets(ctx, match.kind ?? 'secrets_403');
    }
    if (match.surface === 'wordpress') {
      return await handleWordpress(ctx);
    }
    return await handleAdmin(ctx);
  } catch {
    // The trap must never 500 the app — a broken honeypot is worse than no
    // honeypot. A 404 is the "fall through" for an already-claimed path.
    return new Response('Not Found\n', { status: 404 });
  }
}

interface RouteParams {
  params: Promise<{ path?: string[] }>;
}

async function entry(req: Request, ctx: RouteParams): Promise<Response> {
  const { path } = await ctx.params;
  return handle(req, `/${(path ?? []).join('/')}`);
}

export function GET(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
export function POST(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
export function PUT(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
export function PATCH(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
export function DELETE(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
export function HEAD(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
export function OPTIONS(req: Request, ctx: RouteParams) {
  return entry(req, ctx);
}
