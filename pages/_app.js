import { useState, useEffect } from 'react';
import Head from 'next/head';
import Script from 'next/script';
import { SpeedInsights } from '@vercel/speed-insights/next';
import { AuthProvider } from '../lib/auth-context';
import { BookmarkProvider } from '../lib/bookmarks-context';
import { EpisodeBookmarkProvider } from '../lib/episode-bookmarks-context';
import { VotesProvider } from '../lib/votes-context';
import { PlayerProvider, usePlayer } from '../lib/player-context';
import PlayerBar from '../components/PlayerBar';
import Toast from '../components/Toast';

// Google Analytics 4 Measurement ID. Public by design (it ships in the page),
// so a hardcoded fallback is fine; can be overridden via a Vercel env var.
const GA_ID = process.env.NEXT_PUBLIC_GA_ID || 'G-NHEQGSKG9D';

// Inner shell: reads PlayerContext to add bottom padding when the bar is visible.
// The mobile player is a tall stacked layout (~150px + safe-area), not the 72px
// desktop bar, so the compensation is branched by viewport — otherwise the last
// ~80px of every page sits permanently under the mobile player. (audit frontend #3)
function AppShell({ Component, pageProps }) {
  const { currentEpisode } = usePlayer();
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  const pad = currentEpisode
    ? (isMobile ? 'calc(160px + env(safe-area-inset-bottom))' : '80px')
    : 0;
  return (
    <>
      <div style={{ paddingBottom: pad }}>
        <Component {...pageProps} />
      </div>
      <PlayerBar />
      <Toast />
    </>
  );
}

export default function App({ Component, pageProps }) {
  return (
    <AuthProvider>
    <BookmarkProvider>
    <EpisodeBookmarkProvider>
    <VotesProvider>
    <PlayerProvider>
      <Head>
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;500;700&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet" />
        <style>{`
          * { box-sizing: border-box; }
          body { margin: 0; }
          ::-webkit-scrollbar { display: none; }
        `}</style>
      </Head>
      {GA_ID && (
        <>
          {/* gtag.js (186 KB, two long tasks) loads after the page is idle; the
              stub below queues any earlier event in dataLayer, and gtag.js
              replays the queue when it arrives — nothing is lost (QA F2). */}
          <Script
            src={`https://www.googletagmanager.com/gtag/js?id=${GA_ID}`}
            strategy="lazyOnload"
          />
          <Script id="google-analytics" strategy="afterInteractive">
            {`
              window.dataLayer = window.dataLayer || [];
              function gtag(){dataLayer.push(arguments);}
              gtag('js', new Date());
              gtag('config', '${GA_ID}', { allow_google_signals: false, allow_ad_personalization_signals: false });
            `}
          </Script>
        </>
      )}
      <AppShell Component={Component} pageProps={pageProps} />
      {/* Real-visitor load times (Vercel → Speed Insights tab). Visitor counts
          stay in Google Analytics above; this only measures page speed. */}
      <SpeedInsights />
    </PlayerProvider>
    </VotesProvider>
    </EpisodeBookmarkProvider>
    </BookmarkProvider>
    </AuthProvider>
  );
}
