import { useEffect, useState } from 'react';

const FONT = "'Inter', system-ui, -apple-system, sans-serif";

// Listens for lib/toast.js events and shows one notice at a time, bottom
// centre, above the player bar. role=status so screen readers announce it.
export default function Toast() {
  const [toast, setToast] = useState(null);
  useEffect(() => {
    let timer;
    function onToast(e) {
      const d = e.detail || {};
      setToast({ message: d.message, kind: d.kind || 'error' });
      clearTimeout(timer);
      timer = setTimeout(() => setToast(null), d.ms || 5000);
    }
    window.addEventListener('tdc:toast', onToast);
    return () => { window.removeEventListener('tdc:toast', onToast); clearTimeout(timer); };
  }, []);
  if (!toast) return null;
  const error = toast.kind === 'error';
  return (
    <div role="status" aria-live="polite" onClick={() => setToast(null)}
      style={{ position: 'fixed', left: '50%', transform: 'translateX(-50%)', bottom: 'calc(96px + env(safe-area-inset-bottom))', zIndex: 10000,
        maxWidth: 'min(92vw, 480px)', padding: '10px 14px', borderRadius: 8, fontFamily: FONT, fontSize: 13, lineHeight: 1.4, cursor: 'pointer',
        background: error ? '#fff8e8' : '#E8F5F0', color: error ? '#7a4d00' : '#0F6E56', border: `1px solid ${error ? '#e0b060' : '#9fd0bd'}`, boxShadow: '0 4px 20px rgba(0,0,0,0.12)' }}>
      {toast.message}
    </div>
  );
}
