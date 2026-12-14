import { describe, it, expect } from 'vitest';
import { isCloudflareEdge, resolveRailwayClientIp } from '../src/lib/trust-proxy';

describe('isCloudflareEdge', () => {
  it('recognizes a published Cloudflare IPv4 range', () => {
    expect(isCloudflareEdge('104.16.1.1')).toBe(true);
  });

  it('recognizes a published Cloudflare IPv6 range', () => {
    expect(isCloudflareEdge('2606:4700::1')).toBe(true);
  });

  it('rejects a non-Cloudflare IP', () => {
    expect(isCloudflareEdge('94.26.106.240')).toBe(false);
  });
});

describe('resolveRailwayClientIp', () => {
  it('returns null without a verified x-railway-request-id (not a Railway-proxied hit)', () => {
    expect(resolveRailwayClientIp(new Headers({ 'x-real-ip': '203.0.113.9' }))).toBeNull();
  });

  it("trusts Railway's x-real-ip when the reported peer is not a Cloudflare edge", () => {
    expect(
      resolveRailwayClientIp(
        new Headers({ 'x-real-ip': '203.0.113.9', 'x-railway-request-id': 'abc' })
      )
    ).toBe('203.0.113.9');
  });

  it("prefers cf-connecting-ip once Railway's peer verifies as a Cloudflare edge", () => {
    expect(
      resolveRailwayClientIp(
        new Headers({
          'x-real-ip': '104.16.1.1',
          'x-railway-request-id': 'abc',
          'cf-connecting-ip': '94.26.106.240',
        })
      )
    ).toBe('94.26.106.240');
  });

  it('falls back to x-real-ip when cf-connecting-ip is absent despite a Cloudflare peer', () => {
    expect(
      resolveRailwayClientIp(
        new Headers({ 'x-real-ip': '104.16.1.1', 'x-railway-request-id': 'abc' })
      )
    ).toBe('104.16.1.1');
  });

  it('ignores a forged cf-connecting-ip when the peer is not a verified Cloudflare edge', () => {
    expect(
      resolveRailwayClientIp(
        new Headers({
          'x-real-ip': '203.0.113.9',
          'x-railway-request-id': 'abc',
          'cf-connecting-ip': '1.2.3.4',
        })
      )
    ).toBe('203.0.113.9');
  });
});
