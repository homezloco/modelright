/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  async headers() {
    return [
      {
        // Baseline hardening for every route (pages + API). API routes
        // that set their own CORS headers do so per-response; these are
        // additive and don't conflict.
        source: '/:path*',
        headers: [
          // Site is HTTPS-only at modelright.dev.
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          // Registry content is never framed; belt-and-suspenders with
          // X-Frame-Options for older clients. A standalone
          // frame-ancestors directive keeps CSP narrow — the site's
          // inline styles rule out a broader policy for now.
          { key: 'X-Frame-Options', value: 'DENY' },
          {
            key: 'Content-Security-Policy',
            value: "frame-ancestors 'none'",
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
