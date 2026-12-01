import type { Metadata } from 'next';
import Link from 'next/link';
import HeaderSearch from '@/components/HeaderSearch';
import AnalyticsBeacon from '@/components/AnalyticsBeacon';
import { db } from '@/db/client';
import { ingestLog } from '@/db/schema';
import { eq, desc } from 'drizzle-orm';
import { formatFreshness } from '@/lib/freshness';

const siteUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://modelright.dev';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'modelright — AI model specification & pricing registry',
  description:
    'Continuously updated specs, context windows, and per-million-token pricing across LLMs and vision models — with rankings, comparisons, a cost calculator, and a public API.',
};

async function getFreshnessText() {
  try {
    const latestSync = await db
      .select({ createdAt: ingestLog.createdAt })
      .from(ingestLog)
      .where(eq(ingestLog.source, 'openrouter'))
      .orderBy(desc(ingestLog.createdAt))
      .limit(1);

    if (latestSync.length > 0) {
      return formatFreshness(latestSync[0].createdAt);
    }
  } catch (e) {
    // Freshness unavailable — keep footer minimal
  }
  return '';
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const freshnessText = await getFreshnessText();

  return (
    <html lang="en">
      <body
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          backgroundColor: '#0a0f1a',
          color: '#e2e8f0',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          margin: 0,
        }}
      >
        <header
          style={{
            borderBottom: '1px solid #1e293b',
            backgroundColor: '#0f172a',
            padding: '1rem 2rem',
          }}
        >
          <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Link href="/" style={{ fontWeight: 700, fontSize: '1.25rem', color: '#fff', textDecoration: 'none' }}>
              modelright
            </Link>
            <nav style={{ display: 'flex', gap: '1.5rem', alignItems: 'center' }}>
              <Link href="/models" style={{ color: '#94a3b8', textDecoration: 'none' }}>
                Models
              </Link>
              <Link href="/compare" style={{ color: '#94a3b8', textDecoration: 'none' }}>
                Compare
              </Link>
              <Link href="/alternatives/artificial-analysis" style={{ color: '#94a3b8', textDecoration: 'none' }}>
                Alternatives
              </Link>
              <Link href="/changes" style={{ color: '#94a3b8', textDecoration: 'none' }}>
                Changes
              </Link>
              <Link href="/api" style={{ color: '#94a3b8', textDecoration: 'none' }}>
                API
              </Link>
            </nav>
            <HeaderSearch />
          </div>
        </header>

        <main style={{ flex: 1, maxWidth: '1200px', width: '100%', margin: '0 auto', padding: '2rem 1rem', boxSizing: 'border-box' }}>
          {children}
        </main>
        <AnalyticsBeacon />

        <footer style={{ borderTop: '1px solid #1e293b', backgroundColor: '#0f172a', padding: '1.5rem 2rem', marginTop: 'auto', color: '#64748b', fontSize: '0.875rem' }}>
          <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              &copy; {new Date().getFullYear()} modelright. AI model specification & pricing registry.
              <span style={{ marginLeft: '1rem', color: '#475569' }}>{freshnessText}</span>
            </div>
            <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
              <Link href="/changes" style={{ color: '#64748b', textDecoration: 'none' }}>
                Changes
              </Link>
              <Link href="/api" style={{ color: '#64748b', textDecoration: 'none' }}>
                API
              </Link>
              <Link href="/alternatives/artificial-analysis" style={{ color: '#64748b', textDecoration: 'none' }}>
                Alternatives
              </Link>
              <a href="/agents.txt" style={{ color: '#64748b', textDecoration: 'none' }}>
                agents.txt
              </a>
              <a href="https://livegraph.ai" target="_blank" rel="noopener noreferrer" style={{ color: '#64748b', textDecoration: 'none' }}>
                Built with LiveGraph
              </a>
              <a href="https://github.com/homezloco/modelright" target="_blank" rel="noopener noreferrer" style={{ color: '#64748b', textDecoration: 'none' }}>
                GitHub
              </a>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
