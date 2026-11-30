// Honeypot trap-path matcher (ported from RootWatch's honeypot router).
// Serves fake vulnerable surfaces for unauthenticated probes and records
// everything they do — theatre plus a ledger.
//
// HARD invariants:
//  - Only paths matched below are ever claimed — no prefix wildcards that
//    could shadow a real route added later. Bare /admin is a REAL page
//    here; only named probe paths under it (/admin/login etc.) are bait.
//  - Pure + edge-safe: src/middleware.ts imports this in the edge
//    runtime, so no node-only or db imports may ever appear here.

export type HoneypotSurface = 'wordpress' | 'admin' | 'secrets';

export type SecretsKind =
  | 'env'
  | 'phpinfo'
  | 'git'
  | 'error_log'
  | 'wp_config_src'
  | 'npmrc'
  | 'pipconf'
  | 'backup_sql'
  | 'secrets_403';

export interface TrapMatch {
  surface: HoneypotSurface;
  kind?: SecretsKind;
}

export function safeDecode(p: string): string {
  try {
    return decodeURIComponent(p);
  } catch {
    return p;
  }
}

/**
 * Path → trap surface, or null to let the request fall through to the real
 * app. Checks the raw path AND its percent-decoded forms — scanners request
 * /%2eenv and /%252eenv-style encodings specifically to bypass naive
 * blocklists.
 */
export function matchHoneypotPath(rawPath: string): TrapMatch | null {
  const candidates = [rawPath];
  let cur = rawPath;
  for (let i = 0; i < 2; i++) {
    const next = safeDecode(cur);
    if (next === cur) break;
    candidates.push(next);
    cur = next;
  }
  for (const path of candidates) {
    const m = matchDecoded(path);
    if (m) return m;
  }
  return null;
}

// Classic webshell/bait filenames scanners drop probes at — claimed as
// generic admin 'scan' theatre (a plausible php-fpm 404 keeps them
// re-scanning without implying a shell exists).
const WEBSHARE_SHELLS = /^\/[\w-]*\/(c99|r57|wso[0-9.]*|b374k|alfa?|shell|cmd|eval|uploader|filemanager|fm|ws|mini|tiny|x|xx|404|777|priv8|indoxploit|leaf|mariju?ana)\.php$/;

function matchDecoded(path: string): TrapMatch | null {
  // Collapse leading slashes — /%2f%2eenv decodes to //.env.
  const p = path.replace(/^\/+/, '/').toLowerCase();

  // --- secrets / files (bait content, no login flow) ---
  if (/^\/\.env(\.|~|$)/.test(p)) return { surface: 'secrets', kind: 'env' };
  if (p === '/.env' || p === '/env' || p === '/_environment') {
    return { surface: 'secrets', kind: 'env' };
  }
  if (/^\/[\w.-]+\.env$/.test(p) || p === '/env.bak' || p === '/env.old') {
    return { surface: 'secrets', kind: 'env' };
  }
  if (p === '/.git/config' || p === '/.git/head' || p === '/.git/index' || p === '/.gitignore') {
    return { surface: 'secrets', kind: 'git' };
  }
  if (p.startsWith('/.git/')) return { surface: 'secrets', kind: 'secrets_403' };
  if (/phpinfo/.test(p) || p.startsWith('/_profiler')) {
    return { surface: 'secrets', kind: 'phpinfo' };
  }
  if (p === '/error_log' || p === '/error.log' || p.endsWith('/error_log') || p.endsWith('/error.log')) {
    return { surface: 'secrets', kind: 'error_log' };
  }
  // wp-config.php itself "executes" (the wp-*.php rule below handles it);
  // only leaked backup/source variants serve source.
  if (/^\/wp-config\.(txt|php\.(bak|old|save|orig|swp)|php~|zip|tar|gz)/.test(p)) {
    return { surface: 'secrets', kind: 'wp_config_src' };
  }
  if (p === '/wp-config-sample.php') return { surface: 'secrets', kind: 'wp_config_src' };
  // Credential-carrying bait files — these serve content, not 403s.
  if (p === '/.npmrc') return { surface: 'secrets', kind: 'npmrc' };
  if (p === '/pip.conf' || p === '/.pypirc' || p.endsWith('/pip.conf')) {
    return { surface: 'secrets', kind: 'pipconf' };
  }
  if (/^\/(backup|dump|db|database)[-_\w.]*\.sql(\.gz)?$/.test(p) || /^\/[\w-]*\.sql(\.gz)?$/.test(p)) {
    return { surface: 'secrets', kind: 'backup_sql' };
  }
  // High-value probes that get a believable nginx 403 — the file "exists"
  // but is denied. NOTE: /.well-known is deliberately absent — this app
  // serves real discovery docs under it.
  if (
    /^\/(backup|dump|db_backup|credentials|secrets|server-status|server-info|info|console_jmx|\.ds_store|\.htpasswd|id_rsa|\.ssh|\.aws|\.docker|\.svn|\.hg|_ignition|_debugbar|telescope|horizon|vendor\/|composer\.(json|lock)|package(-lock)?\.json|yarn\.lock|service-account\.json|service_account\.json|serviceaccountkey\.json|firebase-adminsdk\.json|firebase-service-account\.json|\.firebaserc|key\.json|key\.pem|server\.key|\.gcloud\/|\.claude|\.cursor|\.codex\/|\.gemini\/|\.windsurfrules|\.continue\/|\.amp\/|mcp\.json|\.anthropic\/|\.config\/openai|\.circleci\/|\.travis\.yml|\.drone\.yml|bitbucket-pipelines\.yml|azure-pipelines\.yml|buildspec\.yml|buildspec\.yaml|jenkinsfile|terraform\.tfstate|\.netlify\/|netlify\.toml|vercel\.json|\.vercel\/|fly\.toml|railway\.toml|serverless\.yml|elmah\.axd|trace\.axd|v1\/secret\/data|nacos\/|litellm\/|flowise\/)/.test(
      p
    )
  ) {
    return { surface: 'secrets', kind: 'secrets_403' };
  }

  // --- wordpress ---
  if (p === '/xmlrpc.php' || /^\/[\w-]+\/xmlrpc\.php$/.test(p)) return { surface: 'wordpress' };
  // Subdirectory WP installs — scanners probe /blog/, /site/, /new/… prefixes.
  if (
    /^\/(blog|site|web|new|old|test|wp|cms|demo|shop)\/(wp-(login|admin|content|includes|json)|xmlrpc\.php|wp-[a-z-]+\.php|readme\.html|license\.txt)/.test(
      p
    )
  ) {
    return { surface: 'wordpress' };
  }
  if (p === '/wp-login.php' || p === '/wp-login' || p.startsWith('/wordpress/wp-login')) {
    return { surface: 'wordpress' };
  }
  if (p === '/wp-admin' || p.startsWith('/wp-admin/') || p.startsWith('/wordpress/wp-admin')) {
    return { surface: 'wordpress' };
  }
  if (p.startsWith('/wp-json') || p.startsWith('/wordpress/wp-json')) {
    return { surface: 'wordpress' };
  }
  if (
    p.startsWith('/wp-content') ||
    p.startsWith('/wp-includes') ||
    /^\/wp-[a-z-]+\.php/.test(p) ||
    /(^|\/)readme\.html$/.test(p) ||
    /(^|\/)license\.txt$/.test(p) ||
    p.startsWith('/wordpress/')
  ) {
    return { surface: 'wordpress' };
  }

  // --- phpMyAdmin → folded into generic admin login theatre ---
  if (
    p === '/phpmyadmin' ||
    p.startsWith('/phpmyadmin/') ||
    p.startsWith('/pma') ||
    p.startsWith('/myadmin') ||
    p.startsWith('/adminer') ||
    p.startsWith('/dbadmin') ||
    p.startsWith('/sqladmin') ||
    p.startsWith('/websql')
  ) {
    return { surface: 'admin' };
  }

  // --- generic admin console ---
  // /admin itself is a REAL app route (token-gated ops page) — only the
  // named probe paths below are claimed, never the bare path or a prefix.
  if (
    p === '/administrator' ||
    p.startsWith('/administrator/') ||
    p === '/admin/config' ||
    p === '/admin/setup' ||
    p === '/admin/login' ||
    p === '/debug' ||
    p === '/uploads' ||
    p.startsWith('/uploads/') ||
    p.startsWith('/manager/') ||
    p.startsWith('/boaform') ||
    p.startsWith('/cgi-bin/') ||
    p.startsWith('/vendor/phpunit') ||
    p === '/jmx-console' ||
    p.startsWith('/jmx-console/') ||
    p === '/hudson' ||
    p.startsWith('/hudson/') ||
    p === '/console' ||
    p.startsWith('/dana-') ||
    // VPN / exchange / panel probes — generic login theatre.
    p === '/hnap1' ||
    p === '/login.cgi' ||
    p.startsWith('/owa/') ||
    p.startsWith('/ecp/') ||
    p.startsWith('/remote/') ||
    p.startsWith('/global-protect/') ||
    p.startsWith('/vpn') ||
    p.startsWith('/sslvpn') ||
    p.startsWith('/grafana') ||
    p.startsWith('/prometheus') ||
    p.startsWith('/kibana') ||
    p.startsWith('/zabbix') ||
    p.startsWith('/nagios') ||
    p.startsWith('/jenkins') ||
    p === '/script' ||
    p === '/shell' ||
    p.startsWith('/docker/') ||
    p.startsWith('/portainer') ||
    /\/(install|setup)\.php$/.test(p) ||
    WEBSHARE_SHELLS.test(p)
  ) {
    return { surface: 'admin' };
  }

  return null;
}

/** WP-path classification shared by the handler dispatch — subdirectory
 *  installs (/blog/wp-login.php) resolve the same as root-level paths. */
export type WpPathClass = 'xmlrpc' | 'wp-json' | 'wp-login' | 'wp-admin' | 'generic';
export function wpPathClass(path: string): WpPathClass {
  if (/(^|\/)xmlrpc\.php$/.test(path)) return 'xmlrpc';
  if (/(^|\/)wp-json(\/|$)/.test(path)) return 'wp-json';
  if (/(^|\/)wp-login(\.php)?$/.test(path)) return 'wp-login';
  if (/(^|\/)wp-admin(\/|$)/.test(path)) return 'wp-admin';
  return 'generic';
}
