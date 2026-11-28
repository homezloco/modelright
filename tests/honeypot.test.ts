import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { matchHoneypotPath, wpPathClass } from '../src/lib/honeypot';

// Chainable drizzle-client stub — same shape as tests/routes.test.ts.
let insertCalls = 0;
function makeDb() {
  const chain: any = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === 'then') {
          return (resolve: (v: unknown) => void) => resolve([]);
        }
        return () => chain;
      },
    }
  );
  return {
    select: () => chain,
    insert: () => {
      insertCalls += 1;
      return chain;
    },
    update: () => chain,
    delete: () => chain,
  };
}

vi.mock('../src/db/client', () => ({ get db() { return makeDb(); } }));

const hp = await import('../src/app/api/hp/[...path]/route');
const { middleware } = await import('../src/middleware');

function ctx(path: string[]) {
  return { params: Promise.resolve({ path }) };
}

const fakeEvent = { waitUntil: () => {} } as never;

function mwReq(pathname: string) {
  const { NextRequest } = require('next/server');
  return new NextRequest(new URL(pathname, 'http://localhost'));
}

beforeEach(() => {
  insertCalls = 0;
});

// Event recording is fire-and-forget — let in-flight inserts settle so
// counts stay attributable to the test that triggered them.
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 30));
});

describe('honeypot matcher — claims', () => {
  const claimed: Array<[string, string]> = [
    ['/wp-login.php', 'wordpress'],
    ['/wp-login', 'wordpress'],
    ['/wp-admin', 'wordpress'],
    ['/wp-admin/edit.php', 'wordpress'],
    ['/wp-json/wp/v2/users', 'wordpress'],
    ['/xmlrpc.php', 'wordpress'],
    ['/blog/wp-login.php', 'wordpress'],
    ['/wp-content/plugins/akismet/readme.txt', 'wordpress'],
    ['/readme.html', 'wordpress'],
    ['/license.txt', 'wordpress'],
    ['/.env', 'secrets'],
    ['/.env.local', 'secrets'],
    ['/.env.bak', 'secrets'],
    ['/.git/config', 'secrets'],
    ['/.git/HEAD', 'secrets'],
    ['/.npmrc', 'secrets'],
    ['/pip.conf', 'secrets'],
    ['/backup.sql', 'secrets'],
    ['/db_backup.sql.gz', 'secrets'],
    ['/phpinfo.php', 'secrets'],
    ['/error_log', 'secrets'],
    ['/wp-config.php.bak', 'secrets'],
    ['/server-status', 'secrets'],
    ['/phpmyadmin', 'admin'],
    ['/phpmyadmin/index.php', 'admin'],
    ['/pma/setup/index.php', 'admin'],
    ['/adminer.php', 'admin'],
    ['/administrator', 'admin'],
    ['/admin/login', 'admin'],
    ['/admin/config', 'admin'],
    ['/debug', 'admin'],
    ['/vpn/login.html', 'admin'],
    ['/boaform/admin/formLogin', 'admin'],
    ['/cgi-bin/login.cgi', 'admin'],
    ['/wordpress/wp-login.php', 'wordpress'],
    ['/a/b/install.php', 'admin'],
    ['/shell', 'admin'],
    ['/files/shell.php', 'admin'],
    ['/wp-content/uploads/evil.php', 'wordpress'],
    ['/console', 'admin'],
    ['/jenkins/script', 'admin'],
  ];
  for (const [path, surface] of claimed) {
    it(`claims ${path} → ${surface}`, () => {
      const m = matchHoneypotPath(path);
      expect(m).not.toBeNull();
      expect(m!.surface).toBe(surface);
    });
  }
});

describe('honeypot matcher — never claims real routes', () => {
  const real = [
    '/',
    '/models',
    '/models/openai/gpt-5',
    '/providers',
    '/rankings',
    '/compare',
    '/compare/a-b',
    '/changes',
    '/pick/coding',
    '/calculator',
    '/health',
    '/admin',
    '/admin/analytics',
    '/api/ingest',
    '/api/track',
    '/api/bot-hit',
    '/api/cron/sync',
    '/api/mcp',
    '/api/v1/models',
    '/api/v1/providers',
    '/api/v1/changes',
    '/api/models/search',
    '/.well-known/mcp',
    '/.well-known/agent.json',
    '/.well-known/openapi.json',
    '/sitemap.xml',
    '/robots.txt',
    '/llms.txt',
    '/agents.txt',
    '/openapi.json',
    '/efde6ac81f9a5669a598e75a7b8fc1dd.txt',
    '/favicon.ico',
    '/foo.php', // generic *.php not on the trap list stays real
  ];
  for (const path of real) {
    it(`does not claim ${path}`, () => {
      expect(matchHoneypotPath(path)).toBeNull();
    });
  }
});

describe('honeypot matcher — encoding bypasses', () => {
  it('claims single-encoded trap paths', () => {
    expect(matchHoneypotPath('/%2eenv')?.surface).toBe('secrets');
    expect(matchHoneypotPath('/%77p-login.php')?.surface).toBe('wordpress');
    expect(matchHoneypotPath('/.git%2fconfig')?.surface).toBe('secrets');
  });
  it('claims double-encoded trap paths', () => {
    expect(matchHoneypotPath('/%252eenv')?.surface).toBe('secrets');
  });
  it('does not claim traversal or garbage', () => {
    expect(matchHoneypotPath('/..%2f.env')).toBeNull();
    expect(matchHoneypotPath('/%zz')).toBeNull();
  });
});

describe('wpPathClass', () => {
  it('classifies root and subdirectory wp paths', () => {
    expect(wpPathClass('/xmlrpc.php')).toBe('xmlrpc');
    expect(wpPathClass('/wp-json/wp/v2/users')).toBe('wp-json');
    expect(wpPathClass('/wp-login.php')).toBe('wp-login');
    expect(wpPathClass('/blog/wp-login.php')).toBe('wp-login');
    expect(wpPathClass('/wp-admin/edit.php')).toBe('wp-admin');
    expect(wpPathClass('/wp-content/x')).toBe('generic');
  });
});

describe('honeypot handler', () => {
  it('GET /wp-login.php serves fake WP login with PHP header', async () => {
    const res = await hp.GET(new Request('http://localhost/wp-login.php'), ctx(['wp-login.php']));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-powered-by')).toBe('PHP/8.2.15');
    const text = await res.text();
    expect(text).toContain('name="log"');
    expect(text).toContain('name="pwd"');
    expect(res.headers.get('set-cookie')).toContain('hp_sess=');
  });

  it('POST /wp-login.php records the login and redirects to wp-admin', async () => {
    const req = new Request('http://localhost/wp-login.php', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'log=admin&pwd=hunter2&redirect_to=/wp-admin/',
    });
    const res = await hp.POST(req, ctx(['wp-login.php']));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/wp-admin/');
    expect(res.headers.get('set-cookie')).toContain('hp_auth=1');
    await new Promise((r) => setTimeout(r, 20));
    expect(insertCalls).toBe(1);
  });

  it('GET /wp-admin/ without hp_auth redirects to wp-login', async () => {
    const res = await hp.GET(new Request('http://localhost/wp-admin/'), ctx(['wp-admin']));
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/wp-login.php');
  });

  it('GET /.env serves fake secrets', async () => {
    const res = await hp.GET(new Request('http://localhost/.env'), ctx(['.env']));
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain('DB_PASSWORD=db_');
    expect(text).toContain('AWS_ACCESS_KEY_ID=AKIA');
    await new Promise((r) => setTimeout(r, 20));
    expect(insertCalls).toBe(1);
  });

  it('GET /phpmyadmin serves the pma login page', async () => {
    const res = await hp.GET(new Request('http://localhost/phpmyadmin'), ctx(['phpmyadmin']));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('pma_username');
  });

  it('GET /administrator serves the generic admin login', async () => {
    const res = await hp.GET(new Request('http://localhost/administrator'), ctx(['administrator']));
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('Admin Console');
  });

  it('unlisted paths under /api/hp are a plain 404 (never claimed)', async () => {
    const res = await hp.GET(new Request('http://localhost/api/hp/models'), ctx(['models']));
    expect(res.status).toBe(404);
    expect(insertCalls).toBe(0);
  });

  it('bare /admin is never claimed', async () => {
    const res = await hp.GET(new Request('http://localhost/api/hp/admin'), ctx(['admin']));
    expect(res.status).toBe(404);
  });
});

// Surface coverage — every theatre branch renders and records. Requests
// carry hp_auth=1 where an interior (post-login) page is expected.
describe('honeypot handler — surface coverage', () => {
  const authed = (path: string) =>
    new Request(`http://localhost${path}`, { headers: { cookie: 'hp_auth=1' } });
  const get = (path: string, init?: RequestInit) =>
    hp.GET(new Request(`http://localhost${path}`, init), ctx(path.split('/').filter(Boolean)));
  const post = (path: string, body: string, ct = 'application/x-www-form-urlencoded') =>
    hp.POST(
      new Request(`http://localhost${path}`, {
        method: 'POST',
        headers: { 'content-type': ct },
        body,
      }),
      ctx(path.split('/').filter(Boolean))
    );

  it('authed wp-admin interior pages render wp chrome', async () => {
    for (const p of [
      '/wp-admin/',
      '/wp-admin/upload.php',
      '/wp-admin/plugins.php',
      '/wp-admin/users.php',
      '/wp-admin/themes.php',
      '/wp-admin/tools.php',
      '/wp-admin/options-general.php',
      '/wp-admin/edit-comments.php',
      '/wp-admin/edit.php',
      '/wp-admin/user-new.php',
      '/wp-admin/plugin-install.php',
      '/wp-admin/mystery.php',
    ]) {
      const res = await hp.GET(authed(p), ctx(p.split('/').filter(Boolean)));
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('adminmenu');
    }
  });

  it('wp-json serves index and fake user enum', async () => {
    const res = await get('/wp-json');
    expect(res.status).toBe(200);
    const users = await get('/wp-json/wp/v2/users');
    expect(await users.json()).toHaveLength(3);
  });

  it('xmlrpc answers listMethods and auth failures', async () => {
    const m = await post('/xmlrpc.php', '<?xml?><methodCall><methodName>system.listMethods</methodName></methodCall>', 'text/xml');
    expect(await m.text()).toContain('wp.getUsersBlogs');
    const f = await post('/xmlrpc.php', '<?xml?><methodCall><methodName>wp.getUsersBlogs</methodName></methodCall>', 'text/xml');
    expect(await f.text()).toContain('Incorrect username or password');
  });

  it('admin-ajax dies with 0 and heartbeat returns JSON', async () => {
    const z = await post('/wp-admin/admin-ajax.php', 'action=frobnicate');
    expect(await z.text()).toBe('0');
    const hb = await post('/wp-admin/admin-ajax.php', 'action=heartbeat');
    expect(await hb.json()).toEqual({ success: true, 'wp-auth-check': true });
  });

  it('authed wp-admin POST records a submit and redirects back', async () => {
    const res = await hp.POST(
      new Request('http://localhost/wp-admin/options.php', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'hp_auth=1',
          referer: 'http://localhost/wp-admin/options-general.php',
        },
        body: 'blogname=x',
      }),
      ctx(['wp-admin', 'options.php'])
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/wp-admin/options-general.php');
  });

  it('authed wp-admin raw upload records upload and redirects', async () => {
    const res = await hp.POST(
      new Request('http://localhost/wp-admin/async-upload.php', {
        method: 'POST',
        headers: {
          'content-type': 'multipart/form-data; boundary=x',
          cookie: 'hp_auth=1',
        },
        body: '--x\nContent-Disposition: form-data; name="f"; filename="evil.php"\n\n<?php ?>\n--x--',
      }),
      ctx(['wp-admin', 'async-upload.php'])
    );
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toBe('/wp-admin/upload.php');
  });

  it('fingerprint bait: readme/license/plugin/theme/endpoint', async () => {
    expect((await get('/readme.html')).status).toBe(200);
    const lic = await get('/license.txt');
    expect(await lic.text()).toContain('GNU GENERAL PUBLIC LICENSE');
    const pr = await get('/wp-content/plugins/contact-form-7/readme.txt');
    expect(await pr.text()).toContain('Stable tag:');
    const ts = await get('/wp-content/themes/twentytwenty/style.css');
    expect(ts.headers.get('content-type')).toContain('text/css');
    const ep = await get('/wp-content/plugins/revslider/slider.php');
    expect((await ep.json()).data.error).toBe('invalid_nonce');
    const miss = await get('/wp-content/plugins/x/binary.bin');
    expect(miss.status).toBe(404);
  });

  it('secrets surface: every kind serves content', async () => {
    expect(await (await get('/.npmrc')).text()).toContain('_authToken=npm_');
    expect(await (await get('/pip.conf')).text()).toContain('extra-index-url');
    const sql = await get('/backup.sql');
    expect(sql.headers.get('content-disposition')).toContain('backup.sql');
    expect(await sql.text()).toContain('wp_users');
    expect(await (await get('/.git/config')).text()).toContain('repositoryformatversion');
    expect(await (await get('/.git/HEAD')).text()).toContain('ref: refs/heads/main');
    expect(await (await get('/.gitignore')).text()).toContain('node_modules');
    expect((await get('/.git/refs/heads/main')).status).toBe(403);
    expect(await (await get('/phpinfo.php')).text()).toContain('PHP Version 8.2.15');
    expect(await (await get('/error_log')).text()).toContain('PHP Fatal error');
    expect(await (await get('/wp-config.php.bak')).text()).toContain('DB_PASSWORD');
    const forbidden = await get('/server-status');
    expect(forbidden.status).toBe(403);
    expect(await forbidden.text()).toContain('nginx/1.24.0');
  });

  it('pma: login POST → index redirect; authed GET → main page', async () => {
    const login = await post('/phpmyadmin/index.php', 'pma_username=root&pma_password=toor');
    expect(login.status).toBe(302);
    expect(login.headers.get('location')).toBe('/phpmyadmin/index.php');
    const main = await hp.GET(authed('/phpmyadmin/index.php'), ctx(['phpmyadmin', 'index.php']));
    expect(await main.text()).toContain('app_production');
  });

  it('admin console: login POST → /administrator/; interior pages render', async () => {
    const login = await post('/admin/login', 'username=ops&password=x');
    expect(login.status).toBe(302);
    expect(login.headers.get('location')).toBe('/administrator/');
    for (const p of [
      '/administrator/',
      '/administrator/users',
      '/administrator/files',
      '/administrator/database',
      '/administrator/settings',
      '/administrator/logs',
      '/admin/config',
    ]) {
      const res = await hp.GET(authed(p), ctx(p.split('/').filter(Boolean)));
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('Admin Console');
    }
  });

  it('admin console: unauthed interior GET → login page; POST submit/upload recorded', async () => {
    const interior = await get('/administrator/users');
    expect(await interior.text()).toContain('Sign in');
    const submit = await hp.POST(
      new Request('http://localhost/administrator/settings', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', cookie: 'hp_auth=1' },
        body: 'site_name=x',
      }),
      ctx(['administrator', 'settings'])
    );
    expect(submit.status).toBe(302);
    const upload = await hp.POST(
      new Request('http://localhost/administrator/files', {
        method: 'POST',
        headers: { 'content-type': 'multipart/form-data; boundary=x', cookie: 'hp_auth=1' },
        body: '--x\nContent-Disposition: form-data; name="f"; filename="web.zip"\n\nPK\n--x--',
      }),
      ctx(['administrator', 'files'])
    );
    expect(upload.status).toBe(302);
    expect(upload.headers.get('location')).toBe('/administrator/files');
    // Unauthenticated interior POSTs hit the login wall and get recorded.
    const unauthedPost = await post('/administrator/database', 'sql=DROP+TABLE+users');
    expect(unauthedPost.status).toBe(302);
  });

  it('planted honeytoken replay is flagged in meta', async () => {
    const { honeypotSeeds } = await import('../src/lib/honeypot-server');
    const seeds = honeypotSeeds();
    const res = await post(
      '/wp-login.php',
      `log=${seeds.wpAdminUser}&pwd=${seeds.wpDbPass}`
    );
    expect(res.status).toBe(302);
    // The event insert is fire-and-forget; planted detection exercised via
    // plantedCredMatch directly (the insert itself is covered above).
    const { plantedCredMatch } = await import('../src/lib/honeypot-server');
    expect(plantedCredMatch(seeds.wpAdminUser, seeds.wpDbPass)).toBe('wp_admin_user');
    expect(plantedCredMatch('nope', 'nope')).toBeNull();
  });
});

describe('middleware trap routing', () => {
  it('rewrites claimed trap paths to /api/hp/*', async () => {
    const res = middleware(mwReq('/wp-login.php'), fakeEvent);
    expect(res.headers.get('x-middleware-rewrite')).toContain('/api/hp/wp-login.php');
    const res2 = middleware(mwReq('/.env'), fakeEvent);
    expect(res2.headers.get('x-middleware-rewrite')).toContain('/api/hp/.env');
    const res3 = middleware(mwReq('/administrator/'), fakeEvent);
    expect(res3.headers.get('x-middleware-rewrite')).toContain('/api/hp/administrator/');
  });

  it('passes real routes through untouched', () => {
    for (const p of ['/', '/models', '/admin', '/.well-known/mcp', '/api/v1/models']) {
      const res = middleware(mwReq(p), fakeEvent);
      expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    }
  });
});
