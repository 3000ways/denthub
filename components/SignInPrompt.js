import Head from 'next/head';
import SiteNav from './SiteNav';
import Footer from './Footer';
import { useAuth } from '../lib/auth-context';

const GREEN = '#0F6E56';
const FONT_BODY = "'Inter', system-ui, -apple-system, sans-serif";

// The signed-out view of a members-only page (Saved, Profile, My resources).
// QA finding F8: these pages used to router.replace('/') with no explanation,
// so a shared or bookmarked link dropped the visitor on the home hero. Now
// the page keeps its URL and says why it is empty, with the same one-button
// sign-in that /my-listening already used. After Google sign-in the browser
// returns to this same URL, so the content appears where the visitor expected.
export function SignInPrompt({ icon = '🔒', title, body }) {
  const { signInWithGoogle } = useAuth();
  return (
    <div style={{ padding: '60px 0', textAlign: 'center', fontFamily: FONT_BODY }}>
      <div style={{ fontSize: 36, marginBottom: 16 }} aria-hidden="true">{icon}</div>
      <div style={{ fontSize: 16, fontWeight: 600, color: '#111', marginBottom: 8 }}>{title}</div>
      {body && <div style={{ fontSize: 14, color: '#6f6f6a', marginBottom: 24, maxWidth: 420, margin: '0 auto 24px' }}>{body}</div>}
      <button onClick={signInWithGoogle}
        style={{ padding: '10px 24px', background: GREEN, color: '#fff', border: 'none', borderRadius: 6, fontSize: 14, fontWeight: 600, cursor: 'pointer', fontFamily: FONT_BODY }}>
        Sign in with Google
      </button>
    </div>
  );
}

// Whole-page shell for the signed-out state: nav, the prompt, footer.
export function SignedOutPage({ pageTitle, icon, title, body }) {
  return (
    <>
      <Head>
        <title>{pageTitle} — The Dental Commute</title>
        <meta name="robots" content="noindex" />
      </Head>
      <div style={{ background: '#f5f2eb', backgroundImage: 'radial-gradient(#c2b89a 1px, transparent 1px)', backgroundSize: '22px 22px', minHeight: '100vh', fontFamily: FONT_BODY }}>
        <SiteNav />
        <main style={{ maxWidth: 760, margin: '0 auto', padding: '40px 20px 100px' }}>
          <SignInPrompt icon={icon} title={title} body={body} />
        </main>
        <Footer />
      </div>
    </>
  );
}
