import { useState, useEffect } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import SiteNav from '../components/SiteNav';
import Footer from '../components/Footer';
import { SpotlightCard } from '../components/SpotlightCard';
import { AiVoiceToggle } from '../components/AiVoiceToggle';
import { fetchEpisodesByTag, BROWSE_PAGE_SIZE } from '../lib/home-feed';
import { useAiVoiceExclusion } from '../lib/use-ai-voice-pref';
import { supabase } from '../lib/supabase';

const FONT_BODY    = "'Inter', system-ui, -apple-system, sans-serif";
const FONT_DISPLAY = "'Playfair Display', Georgia, serif";
const GREEN  = '#0F6E56';
const BORDER = '#e8e8e8';

const EYEBROW = { goal: 'Listen by goal', interest: 'By clinical area', career: 'For your stage' };

// "See all" page for one tag (goal / clinical area / career stage). Reached from
// the home-page Discover carousels' "See all →" link. Server-renders the first
// page for SEO, then Load More / search fetch client-side from /api/browse-episodes.
// A tag belongs to exactly one quiz question (goal / interest / career), so the
// page's "kind" is looked up from the tag — it is not part of the URL any more.
// Why: the old `/browse?tag=X&kind=Y` links and the bare `/browse?tag=X` served
// the same page with two different self-declared canonicals, and Google flagged
// one of them as "Duplicate, Google chose different canonical than user"
// (Search Console, 2026-11). One URL per tag now; the old `kind` form 301s here.
const KIND_BY_QUESTION = { working_on: 'goal', interest: 'interest', career_stage: 'career' };
async function kindForTag(tag) {
  try {
    const { data } = await supabase
      .from('quiz_options')
      .select('question_key')
      .eq('label', tag)
      .limit(1)
      .maybeSingle();
    return KIND_BY_QUESTION[data?.question_key] || '';
  } catch { return ''; }
}

export async function getServerSideProps({ query, res }) {
  const tag  = typeof query.tag  === 'string' ? query.tag  : '';
  if (!tag) return { notFound: true };
  // Legacy `&kind=` URLs (home-page "See all" links until 2026-11, old sitemap):
  // permanently redirect to the one canonical URL so Google consolidates them.
  if (typeof query.kind !== 'undefined') {
    return { redirect: { destination: `/browse?tag=${encodeURIComponent(tag)}`, permanent: true } };
  }
  let initialItems = [], total = 0, kind = '';
  try {
    const [r, k] = await Promise.all([
      fetchEpisodesByTag({ tag, offset: 0, limit: BROWSE_PAGE_SIZE, withCount: true }),
      kindForTag(tag),
    ]);
    initialItems = r.items;
    total = r.total ?? 0;
    kind = k;
  } catch {}
  if (!total) return { notFound: true }; // unknown / empty tag → 404, never an empty page
  // Same HTML for every visitor (the AI-voice filter runs client-side), so let the
  // CDN share it: fresh for 5 min, then served stale instantly while it refreshes.
  // Without this every visit re-ran the slow tag-count query.
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
  return { props: { tag, kind, initialItems, total } };
}

export default function BrowsePage({ tag, kind, initialItems, total }) {
  const [items, setItems]   = useState(initialItems);
  const [count, setCount]   = useState(total);
  const [offset, setOffset] = useState(initialItems.length);
  const [hasMore, setHasMore] = useState(initialItems.length < total);
  const [loading, setLoading] = useState(false);
  const [input, setInput] = useState('');
  const [term, setTerm]   = useState('');
  const [isMobile, setIsMobile] = useState(false);
  const { isHiddenShow } = useAiVoiceExclusion();

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => setTerm(input), 300);
    return () => clearTimeout(t);
  }, [input]);

  const searching = term.trim().length >= 2;
  const visibleItems = items.filter(it => !isHiddenShow(it.resourceId));

  // Re-fetch from the top when the query changes (skip first mount = SSR data).
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    if (!mounted) { setMounted(true); return; }
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ tag, offset: '0', count: '1' });
    if (searching) params.set('q', term.trim());
    fetch(`/api/browse-episodes?${params}`)
      .then(r => r.json())
      .then(d => {
        if (cancelled || d.error) return;
        setItems(d.items || []);
        setCount(d.total ?? 0);
        setOffset(d.nextOffset ?? (d.items || []).length);
        setHasMore(!!d.nextOffset);
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps

  function loadMore() {
    if (loading || !hasMore) return;
    setLoading(true);
    const params = new URLSearchParams({ tag, offset: String(offset) });
    if (searching) params.set('q', term.trim());
    fetch(`/api/browse-episodes?${params}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) return;
        setItems(prev => [...prev, ...(d.items || [])]);
        setOffset(d.nextOffset ?? (offset + (d.items || []).length));
        setHasMore(!!d.nextOffset);
      })
      .finally(() => setLoading(false));
  }

  return (
    <>
      <Head>
        {/* One string, not {tag} + text: JSX interpolation put a literal "<!-- -->" in the title Google saw. */}
        <title>{`${tag} — Dental podcast episodes | The Dental Commute`}</title>
        <meta name="description" content={`${total.toLocaleString('en-US')} dental podcast episodes on ${tag}, newest first — curated for dentists on The Dental Commute.`} />
        <link rel="canonical" href={`https://thedentalcommute.com/browse?tag=${encodeURIComponent(tag)}`} />
        <meta property="og:url" content={`https://thedentalcommute.com/browse?tag=${encodeURIComponent(tag)}`} />
        <meta property="og:title" content={`${tag} — The Dental Commute`} />
        <meta property="og:description" content={`Dental podcast episodes on ${tag}, curated for dentists.`} />
        <meta property="og:image" content="https://thedentalcommute.com/og-image.jpg" />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <div style={{ background:'#f5f2eb', backgroundImage:'radial-gradient(#c2b89a 1px, transparent 1px)', backgroundSize:'22px 22px', minHeight:'100vh', fontFamily:FONT_BODY }}>
        <SiteNav />
        <div style={{ maxWidth:1140, margin:'0 auto', padding: isMobile ? '20px 12px 80px' : '40px 28px 100px' }}>

          <Link href="/" style={{ fontSize:13, color:GREEN, textDecoration:'none', fontWeight:500 }}>← Back to home</Link>

          <div style={{ margin:'22px 0 24px' }}>
            {EYEBROW[kind] && (
              <div style={{ fontSize:11, letterSpacing:'0.12em', textTransform:'uppercase', color:'#999', marginBottom:10, fontWeight:600 }}>{EYEBROW[kind]}</div>
            )}
            <h1 style={{ fontSize: isMobile ? 28 : 34, fontWeight:700, color:'#111', lineHeight:1.1, margin:'0 0 8px', letterSpacing:-1, fontFamily:FONT_DISPLAY }}>{tag}</h1>
            <p style={{ fontSize:14, color:'#888', margin:0 }}>
              {searching ? `${count} ${count === 1 ? 'result' : 'results'}` : `${count} ${count === 1 ? 'episode' : 'episodes'}`}
            </p>
          </div>

          {/* Search within this tag + AI-voice filter */}
          <div style={{ display:'flex', alignItems:'center', gap:12, flexWrap:'wrap', marginBottom:24 }}>
            <div style={{ position:'relative', flex:'1 1 320px', maxWidth:520 }}>
              <input value={input} onChange={e => setInput(e.target.value)} placeholder={`Search these episodes…`}
                style={{ width:'100%', boxSizing:'border-box', fontSize:14, fontFamily:FONT_BODY, padding:'11px 34px 11px 14px', borderRadius:8, border:`1px solid ${BORDER}`, outline:'none', background:'#fff', color:'#111' }}
                onFocus={e => e.currentTarget.style.borderColor = GREEN}
                onBlur={e => e.currentTarget.style.borderColor = BORDER} />
              {input && (
                <button onClick={() => { setInput(''); setTerm(''); }} aria-label="Clear search"
                  style={{ position:'absolute', right:10, top:'50%', transform:'translateY(-50%)', background:'none', border:'none', cursor:'pointer', color:'#bbb', fontSize:16, lineHeight:1, padding:4 }}>×</button>
              )}
            </div>
            <AiVoiceToggle isMobile={isMobile} />
          </div>

          {visibleItems.length > 0 ? (
            <div style={{ display:'grid', gridTemplateColumns:`repeat(${isMobile ? 2 : 4}, 1fr)`, gap: isMobile ? 10 : 16 }}>
              {visibleItems.map((item, i) => <SpotlightCard key={item.guid || item.url || i} item={item} />)}
            </div>
          ) : (
            <div style={{ fontSize:14, color:'#999', padding:'40px 0' }}>
              {searching ? `No episodes match “${term.trim()}”.` : 'No episodes to show.'}
            </div>
          )}

          {hasMore && (
            <div style={{ textAlign:'center', marginTop:28 }}>
              <button onClick={loadMore} disabled={loading}
                style={{ fontSize:13, fontWeight:600, fontFamily:FONT_BODY, cursor: loading ? 'default' : 'pointer', padding:'11px 26px', borderRadius:8, border:`1px solid ${BORDER}`, background:'#fff', color: loading ? '#bbb' : GREEN }}>
                {loading ? 'Loading…' : 'Load More'}
              </button>
            </div>
          )}
        </div>
        <Footer />
      </div>
    </>
  );
}
