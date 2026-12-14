// Edge-safe (no node:net — this must run in both the edge runtime and the
// node route runtime) real-client-IP resolution for requests reaching
// Railway's edge. Logic ported from rootwatch's
// server/services/trust-proxy.ts — see that project's AGENTS.md for the
// live probe (2026-12-01) that found naive XFF-position heuristics
// (first- or last-entry) landing on Railway's own internal 152.233.x hop
// instead of the real client.

// Cloudflare's published edge IP ranges (https://www.cloudflare.com/ips-v4,
// https://www.cloudflare.com/ips-v6 — captured 2026-12-01). Only Cloudflare
// controls these — a client can't land here by lying in a header, which is
// what makes the check below meaningful.
const CLOUDFLARE_IPV4: readonly string[] = [
  '173.245.48.0/20',
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '141.101.64.0/18',
  '108.162.192.0/18',
  '190.93.240.0/20',
  '188.114.96.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '162.158.0.0/15',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '172.64.0.0/13',
  '131.0.72.0/22',
];
const CLOUDFLARE_IPV6: readonly string[] = [
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((p) => !Number.isInteger(p) || p < 0 || p > 255)) {
    return null;
  }
  return ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function ipv4InCidr(ip: string, cidr: string): boolean {
  const [range, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const ipInt = ipv4ToInt(ip);
  const rangeInt = ipv4ToInt(range);
  if (ipInt === null || rangeInt === null) return false;
  if (bits === 0) return true;
  const mask = (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (rangeInt & mask);
}

function ipv6ToBigInt(ip: string): bigint | null {
  if (!ip.includes(':')) return null;
  let groups: string[];
  if (ip.includes('::')) {
    const [head, tail] = ip.split('::');
    const headParts = head ? head.split(':') : [];
    const tailParts = tail ? tail.split(':') : [];
    const missing = 8 - headParts.length - tailParts.length;
    if (missing < 0) return null;
    groups = [...headParts, ...Array(missing).fill('0'), ...tailParts];
  } else {
    groups = ip.split(':');
  }
  if (groups.length !== 8) return null;
  let result = 0n;
  for (const part of groups) {
    const val = part === '' ? 0 : parseInt(part, 16);
    if (Number.isNaN(val) || val < 0 || val > 0xffff) return null;
    result = (result << 16n) | BigInt(val);
  }
  return result;
}

function ipv6InCidr(ip: string, cidr: string): boolean {
  const [range, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  const ipBig = ipv6ToBigInt(ip);
  const rangeBig = ipv6ToBigInt(range);
  if (ipBig === null || rangeBig === null) return false;
  const mask = bits === 0 ? 0n : (~0n << BigInt(128 - bits)) & ((1n << 128n) - 1n);
  return (ipBig & mask) === (rangeBig & mask);
}

/** True when `ip` falls inside Cloudflare's published edge ranges. */
export function isCloudflareEdge(ip: string): boolean {
  const trimmed = ip.trim();
  if (trimmed.includes(':')) return CLOUDFLARE_IPV6.some((cidr) => ipv6InCidr(trimmed, cidr));
  if (trimmed.includes('.')) return CLOUDFLARE_IPV4.some((cidr) => ipv4InCidr(trimmed, cidr));
  return false;
}

/**
 * Resolve the real client IP for a request reaching Railway's edge.
 *
 * Railway sanitizes `x-real-ip` to the true TCP peer and stamps
 * `x-railway-request-id` on every request it proxies — a direct-hit
 * request forging either changes nothing, since Railway's own edge is
 * what sets them. That peer is normally the browser itself.
 *
 * When this app's domain is proxied through Cloudflare, that peer becomes
 * Cloudflare's own edge instead — Railway only ever sees that hop. In that
 * case `cf-connecting-ip` (set only by Cloudflare's edge, never forwarded
 * from a client-supplied value) carries the real client. We only trust it
 * when Railway's reported peer itself verifies as a Cloudflare address —
 * otherwise a direct hit to the railway.app host could forge
 * `cf-connecting-ip` and have it believed.
 *
 * Returns null when the request isn't a verified Railway-proxied hit
 * (missing/forged x-railway-request-id) — callers should fall back to
 * their own XFF handling in that case.
 */
export function resolveRailwayClientIp(headers: Headers): string | null {
  const xri = headers.get('x-real-ip');
  if (!xri || !headers.get('x-railway-request-id')) return null;
  const cfIp = headers.get('cf-connecting-ip');
  return cfIp && isCloudflareEdge(xri) ? cfIp : xri;
}
