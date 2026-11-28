import { NextResponse } from 'next/server';
import type { NextRequest, NextFetchEvent } from 'next/server';
import { classifyBot } from '@/lib/analytics';
import { matchHoneypotPath } from '@/lib/honeypot';

// Edge-runtime middleware (q-0042): AI/search crawlers never run the JS
// beacon, so page_views can't see them. Known-bot page fetches are
// recorded via a POST to /api/bot-hit wrapped in event.waitUntil — a bare
// fire-and-forget fetch is killed when the edge isolate freezes after the
// response. No db imports here (edge runtime).
//
// Honeypot (security/hardening): trap paths claimed by matchHoneypotPath()
// are rewritten to the nodejs trap handler at /api/hp/[...path]. The
// explicit-path matcher in src/lib/honeypot.ts is the ONLY claim gate —
// an unmatched path always falls through to the real app unchanged, so
// the broadened matcher entries below can never shadow a real route.
export function middleware(req: NextRequest, event: NextFetchEvent) {
  const pathname = req.nextUrl.pathname;
  if (matchHoneypotPath(pathname)) {
    const url = req.nextUrl.clone();
    url.pathname = `/api/hp${pathname}`;
    return NextResponse.rewrite(url);
  }

  const ua = req.headers.get('user-agent') ?? '';
  if (classifyBot(ua)) {
    // Self-fetch must use plain HTTP: req.url is rebuilt as
    // https://localhost:PORT behind the proxy, and TLS against the
    // local listener fails with ERR_SSL_WRONG_VERSION_NUMBER.
    const hitUrl = new URL('/api/bot-hit', req.url);
    hitUrl.protocol = 'http:';
    event.waitUntil(
      fetch(hitUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          path: pathname.slice(0, 300),
          ua: ua.slice(0, 500),
        }),
      }).catch((e) => console.log(`[mw] bot-hit FAIL ${pathname} ${String(e?.cause ?? e)}`))
    );
  }
  return NextResponse.next();
}

export const config = {
  // Page-ish paths only: exclude API routes, Next internals, and static
  // files with extensions. Discovery files are added back explicitly —
  // bots fetch .well-known/llms.txt/agents.txt/sitemap/robots and those
  // hits are exactly what we want counted.
  matcher: [
    '/((?!api|_next|.*\\.[a-z0-9]+$).*)',
    '/.well-known/:path*',
    '/llms.txt',
    '/agents.txt',
    '/sitemap.xml',
    '/robots.txt',
    // Honeypot probes carrying file extensions or dotfile prefixes — the
    // extensionless half of the trap surface (/wp-admin, /phpmyadmin,
    // /administrator, …) already runs middleware via the page-ish matcher
    // above. Only paths matchHoneypotPath() claims are ever rewritten;
    // everything else falls through with its original handling.
    '/:rest*/:file.php',
    '/:rest*/:file.sql',
    '/:rest*/:file.sql.gz',
    '/:rest*/:file.cgi',
    '/:rest*/:file.log',
    '/:rest*/:file.conf',
    '/:rest*/:file.txt',
    '/:rest*/:file.html',
    '/.:file',
    '/.env.:ext',
    '/.:dir/:path*',
  ],
};
