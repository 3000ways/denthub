import { useState, useEffect } from 'react';
import Link from 'next/link';
import { useHasClaims } from '../lib/use-has-claims';
import { useAuth } from '../lib/auth-context';
import { useBookmarks } from '../lib/bookmarks-context';
import { useEscapeKey } from '../lib/use-escape-key';

const GREEN = '#0F6E56';
const BORDER = '#e8e8e8';
const FONT = "'Inter', system-ui, -apple-system, sans-serif";

export default function SiteNav() {
  const { user, profile, signOut, signInWithGoogle } = useAuth();
  const hasClaims = useHasClaims(user);
  const { count: bookmarkCount } = useBookmarks();
  const [showMenu, setShowMenu] = useState(false);
  const [isMobile, setIsMobile] = useState(null);
  useEscapeKey(showMenu, () => setShowMenu(false));

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  return (
    <>
    <div style={{
      // Sticky on desktop; on mobile it scrolls away with the page. Uses
      // 'relative' (not 'static') on mobile so its z-index takes effect and the
      // account dropdown layers above the hero instead of behind it.
      position: isMobile ? 'relative' : 'sticky', top: 0, zIndex: 200,
      background: 'rgba(245,242,235,0.97)',
      backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)',
      borderBottom: `1px solid ${BORDER}`,
      overflow: 'visible',
    }}>
      <div style={{ height: 3, background: GREEN }} />

      <div style={{
        maxWidth: 1140, margin: '0 auto', padding: isMobile ? '0 14px' : '0 28px',
        height: 53, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        fontFamily: FONT, position: 'relative', overflow: 'visible',
      }}>
        {/* Logo — round mark + wordmark on mobile, wide crop on desktop (same as the home page nav) */}
        <Link href="/" style={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 9, textDecoration: 'none', color: '#111', minWidth: 0,
          ...(isMobile ? {} : { overflow: 'hidden', height: 44 }) }}>
          {isMobile
            ? <>
                <img src="/logo-96.png" alt="" width={34} height={34} style={{ height: 34, width: 34, borderRadius: '50%', flexShrink: 0 }} />
                <span style={{ fontFamily: "'Playfair Display', Georgia, serif", fontWeight: 700, fontSize: 15, letterSpacing: -0.2, whiteSpace: 'nowrap' }}>The Dental Commute</span>
              </>
            : <img src="/wide-logo.png" alt="The Dental Commute" style={{ height: 90, width: 'auto', marginTop: -23, marginBottom: -23, display: 'block' }} />
          }
        </Link>

        {/* Right side */}
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 10 : 20, flexShrink: 0 }}>

          {/* About — hidden on mobile */}
          {!isMobile && (
            <Link href="/about" style={{ fontSize: 13, color: '#777', textDecoration: 'none', fontWeight: 500, flexShrink: 0 }}>
              About
            </Link>
          )}

          {/* Submit a resource — a quiet text link, like the home nav (Play is the only green button) */}
          <Link href="/?submit=1"
            style={{ fontSize: 13, color: '#555', textDecoration: 'none', fontWeight: 500, flexShrink: 0, whiteSpace: 'nowrap' }}>
            {isMobile ? 'Submit' : 'Submit a resource'}
          </Link>

          {/* Saved — only when signed in, hidden on mobile (in dropdown) */}
          {user && !isMobile && (
            <Link href="/saved" style={{ fontSize: 13, color: '#777', textDecoration: 'none', fontWeight: 500, display: 'flex', alignItems: 'center', gap: 5, flexShrink: 0 }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
              </svg>
              Saved{bookmarkCount > 0 ? ` (${bookmarkCount})` : ''}
            </Link>
          )}

          {/* User avatar / dropdown  OR  Sign in button */}
          {user ? (
            <div style={{ position: 'relative', flexShrink: 0 }}>
              <button
                title={profile?.full_name || user.email}
                onClick={() => setShowMenu(v => !v)}
                onBlur={() => setTimeout(() => setShowMenu(false), 150)}
                style={{ fontSize: 13, color: '#555', fontFamily: FONT, background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, padding: 0 }}
              >
                {(profile?.avatar_url || user.user_metadata?.avatar_url) ? (
                  <img
                    src={profile?.avatar_url || user.user_metadata?.avatar_url}
                    alt=""
                    style={{ width: 28, height: 28, borderRadius: '50%', objectFit: 'cover', border: `1px solid ${BORDER}`, flexShrink: 0 }}
                  />
                ) : (
                  <div style={{ width: 28, height: 28, borderRadius: '50%', background: GREEN, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: '#fff', fontWeight: 700, flexShrink: 0 }}>
                    {(profile?.full_name || user.email || '?')[0].toUpperCase()}
                  </div>
                )}
                {!isMobile && (
                  <span style={{ fontSize: 13, color: '#555', maxWidth: 100, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {profile?.full_name || profile?.role || user.email?.split('@')[0]}
                  </span>
                )}
                {!isMobile && profile?.npi_verified && (
                  <span style={{ fontSize: 10, background: GREEN, color: '#fff', padding: '1px 6px', borderRadius: 10, fontWeight: 600, flexShrink: 0 }}>✓ Verified</span>
                )}
                <span style={{ fontSize: 10, color: '#ccc', flexShrink: 0 }}>▾</span>
              </button>

              {showMenu && (
                <div style={{ position: 'absolute', top: 'calc(100% + 10px)', right: 0, background: '#fff', border: `1px solid ${BORDER}`, borderRadius: 8, boxShadow: '0 4px 20px rgba(0,0,0,0.08)', minWidth: 160, zIndex: 300, overflow: 'hidden' }}>
                  <Link href="/my-listening"
                    style={{ display: 'block', padding: '11px 16px', fontSize: 13, color: '#333', textDecoration: 'none', fontFamily: FONT, borderBottom: `1px solid ${BORDER}` }}
                    onMouseEnter={e => e.currentTarget.style.background = '#faf9f6'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                    🎧 My Listening
                  </Link>
                  <Link href="/saved"
                    style={{ display: 'block', padding: '11px 16px', fontSize: 13, color: '#333', textDecoration: 'none', fontFamily: FONT, borderBottom: `1px solid ${BORDER}` }}
                    onMouseEnter={e => e.currentTarget.style.background = '#faf9f6'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                    🔖 Saved{bookmarkCount > 0 ? ` (${bookmarkCount})` : ''}
                  </Link>
                  {hasClaims && (
                    <Link href="/my-resources"
                      style={{ display: 'block', padding: '11px 16px', fontSize: 13, color: '#333', textDecoration: 'none', fontFamily: FONT, borderBottom: `1px solid ${BORDER}` }}
                      onMouseEnter={e => e.currentTarget.style.background = '#faf9f6'}
                      onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                      🎙 My resources
                    </Link>
                  )}
                  <Link href="/about"
                    style={{ display: 'block', padding: '11px 16px', fontSize: 13, color: '#333', textDecoration: 'none', fontFamily: FONT, borderBottom: `1px solid ${BORDER}` }}
                    onMouseEnter={e => e.currentTarget.style.background = '#faf9f6'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                    About
                  </Link>
                  <Link href="/profile"
                    style={{ display: 'block', padding: '11px 16px', fontSize: 13, color: '#333', textDecoration: 'none', fontFamily: FONT, borderBottom: `1px solid ${BORDER}` }}
                    onMouseEnter={e => e.currentTarget.style.background = '#faf9f6'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                    Profile settings
                  </Link>
                  <button
                    onClick={async () => { setShowMenu(false); await signOut(); window.location.href = '/'; }}
                    style={{ display: 'block', width: '100%', textAlign: 'left', padding: '11px 16px', fontSize: 13, color: '#c0392b', background: '#fff', border: 'none', cursor: 'pointer', fontFamily: FONT }}
                    onMouseEnter={e => e.currentTarget.style.background = '#fff5f5'}
                    onMouseLeave={e => e.currentTarget.style.background = '#fff'}>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              onClick={signInWithGoogle}
              style={{ fontSize: 12, padding: '7px 14px', borderRadius: 4, background: '#fff', color: '#555', border: `1px solid ${BORDER}`, cursor: 'pointer', fontFamily: FONT, fontWeight: 600, flexShrink: 0 }}>
              Sign in
            </button>
          )}

        </div>
      </div>
    </div>
    {/* Vertical clearance so the bursting mobile logo doesn't overlap the page content below.
        Kept just past the logo's visible circle; each page's own top padding adds the rest. */}
    {isMobile && <div style={{ height: 52 }} />}
    </>
  );
}
