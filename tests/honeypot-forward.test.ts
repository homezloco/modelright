import { describe, it, expect, vi, afterEach } from 'vitest';
import { forwardHoneypotEvent } from '../src/lib/honeypot-forward';

describe('forwardHoneypotEvent — rootwatch federation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('is a no-op when HONEYPOT_FORWARD_URL / _TOKEN are unset', () => {
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    forwardHoneypotEvent({ path: '/wp-login.php', action: 'login', ip: '1.2.3.4' });
    expect(spy).not.toHaveBeenCalled();
  });

  it('POSTs the event shape to the federation endpoint with a bearer token', async () => {
    vi.stubEnv('HONEYPOT_FORWARD_URL', 'https://rootwatch.example/');
    vi.stubEnv('HONEYPOT_FORWARD_TOKEN', 'rw_test_token');
    const spy = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', spy);

    forwardHoneypotEvent({
      path: '/wp-login.php',
      query: 'redirect_to=/wp-admin/',
      ip: '203.0.113.7',
      ua: 'nuclei',
      method: 'POST',
      surface: 'wordpress',
      action: 'login',
      status: 302,
      body: 'log=a&pwd=b',
      headers: { 'user-agent': 'nuclei' },
      meta: { session: 'hp_abc' },
    });

    await vi.waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    const [url, init] = spy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://rootwatch.example/api/v1/external-honeypot/events');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).authorization).toBe(
      'Bearer rw_test_token'
    );
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({
      sourceApp: 'modelright',
      path: '/wp-login.php',
      query: 'redirect_to=/wp-admin/',
      ip: '203.0.113.7',
      ua: 'nuclei',
      method: 'POST',
      surface: 'wordpress',
      action: 'login',
      status: 302,
      body: 'log=a&pwd=b',
      headers: { 'user-agent': 'nuclei' },
      meta: { session: 'hp_abc' },
    });
  });

  it('swallows a rejecting fetch so the trap is never affected', async () => {
    vi.stubEnv('HONEYPOT_FORWARD_URL', 'https://rootwatch.example');
    vi.stubEnv('HONEYPOT_FORWARD_TOKEN', 'rw_test_token');
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')));
    expect(() =>
      forwardHoneypotEvent({ path: '/.env', action: 'bait' })
    ).not.toThrow();
    // let the rejection land inside the .catch(() => {})
    await Promise.resolve();
  });
});
