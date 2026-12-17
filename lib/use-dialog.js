import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Accessible modal behaviour in one hook (QA F9): while `active`, focus moves
// into the panel, Tab cycles inside it, Escape calls onClose, and focus goes
// back to the opener on close. Spread the returned props onto the panel:
//   const dialog = useDialog(open, close);
//   <div {...dialog.props} aria-label="Report this page">…</div>
export function useDialog(active, onClose, { label } = {}) {
  const ref = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return undefined;
    const opener = typeof document !== 'undefined' ? document.activeElement : null;
    const panel = ref.current;
    const focusables = () => (panel ? Array.from(panel.querySelectorAll(FOCUSABLE)).filter(el => el.offsetParent !== null || el === document.activeElement) : []);
    // Focus the first field (not the close ×) so a keyboard user can start typing.
    const t = setTimeout(() => {
      const list = focusables();
      const first = list.find(el => /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) || list[0] || panel;
      if (first && first.focus) first.focus();
    }, 0);
    function onKeyDown(e) {
      if (e.key === 'Escape') { e.preventDefault(); onCloseRef.current && onCloseRef.current(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const list = focusables();
      if (!list.length) { e.preventDefault(); panel.focus(); return; }
      const first = list[0], last = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(t);
      document.removeEventListener('keydown', onKeyDown);
      if (opener && opener.focus && document.contains(opener)) opener.focus();
    };
  }, [active]);

  return { ref, props: { ref, role: 'dialog', 'aria-modal': 'true', tabIndex: -1, ...(label ? { 'aria-label': label } : {}) } };
}
