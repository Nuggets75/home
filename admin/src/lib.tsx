// Small shared pieces: routing, toasts, dialogs, dates, icons.

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session, User } from './api';

// ---------- routing ----------

let blocker: (() => boolean) | null = null;
/** Ask before leaving (unsaved changes). Return true from fn to allow leaving. */
export function setNavigationBlocker(fn: (() => boolean) | null) { blocker = fn; }

export function navigate(path: string, replace = false) {
  if (path === location.pathname) return;
  if (blocker && !blocker()) return;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}

export function usePath() {
  const [path, setPath] = useState(location.pathname);
  useEffect(() => {
    const on = () => setPath(location.pathname);
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  return path;
}

export function Link({ to, children, className, ...rest }: { to: string; children: ReactNode; className?: string } & React.AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={to}
      className={className}
      onClick={(e) => {
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        navigate(to);
      }}
      {...rest}
    >
      {children}
    </a>
  );
}

// ---------- session ----------

type SessionCtx = Session & { setUser: (u: User | null) => void; refresh: () => Promise<void> };
export const SessionContext = createContext<SessionCtx | null>(null);
export function useSession() {
  const s = useContext(SessionContext);
  if (!s) throw new Error('no session');
  return s;
}

// ---------- toasts ----------

type Toast = { id: number; text: string; tone: 'ok' | 'error' | 'info'; progress?: number };
type ToastApi = {
  show: (text: string, tone?: Toast['tone']) => number;
  update: (id: number, patch: Partial<Toast>) => void;
  dismiss: (id: number) => void;
};
const ToastContext = createContext<ToastApi | null>(null);
export const useToast = () => useContext(ToastContext)!;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = next.current++;
    setToasts((t) => [...t, { id, text, tone }]);
    if (tone !== 'info') setTimeout(() => dismiss(id), tone === 'error' ? 7000 : 2800);
    return id;
  }, [dismiss]);
  const update = useCallback((id: number, patch: Partial<Toast>) => {
    setToasts((t) => t.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    if (patch.tone && patch.tone !== 'info') setTimeout(() => dismiss(id), patch.tone === 'error' ? 7000 : 2800);
  }, [dismiss]);
  const value = useMemo(() => ({ show, update, dismiss }), [show, update, dismiss]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>
            <span>{t.text}</span>
            {t.progress != null && <span className="toast-bar"><span style={{ width: `${Math.round(t.progress * 100)}%` }} /></span>}
            <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => dismiss(t.id)}>×</button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

// ---------- dialogs ----------

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  return (
    <dialog
      ref={ref}
      className={`modal${wide ? ' modal-wide' : ''}`}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
    >
      <div className="modal-inner">
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><Icon name="x" /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

// ---------- formatting ----------

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export function formatDate(ms: number | string | null | undefined) {
  if (!ms) return '';
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? '' : dateFmt.format(d);
}
export function formatWhen(ms: number | null | undefined) {
  if (!ms) return 'never';
  const d = new Date(ms);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `today ${timeFmt.format(d)}`;
  return dateFmt.format(d);
}
export function formatBytes(n: number) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    window.prompt('Copy this:', text);
    return false;
  }
}

// ---------- icons ----------

const P: Record<string, string> = {
  bold: 'M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z',
  italic: 'M10 5h8M6 19h8M14 5l-4 14',
  underline: 'M7 4v7a5 5 0 0 0 10 0V4M5 20h14',
  strike: 'M5 12h14M16.5 7.5C16 5.8 14.3 5 12 5c-2.8 0-4.5 1.3-4.5 3.2 0 1.3.8 2.2 2.4 2.8M7.5 16c.5 1.9 2.2 3 4.5 3 2.9 0 4.7-1.3 4.7-3.3 0-.9-.3-1.6-.9-2.2',
  code: 'm9 8-4 4 4 4M15 8l4 4-4 4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  unlink: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1M4 4l16 16',
  ul: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  ol: 'M10 6h10M10 12h10M10 18h10M4 5h1.5v4M4 9h3M4 15.2c.4-.7 1-1 1.7-1 .8 0 1.3.5 1.3 1.1 0 1.2-3 1.8-3 3.7h3',
  quote: 'M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6',
  codeblock: 'M4 5h16v14H4zM8 10l-2 2 2 2M12 14h4',
  hr: 'M4 12h16M8 7h8M8 17h8',
  alignLeft: 'M4 6h16M4 10h10M4 14h16M4 18h10',
  alignCenter: 'M4 6h16M7 10h10M4 14h16M7 18h10',
  alignRight: 'M4 6h16M10 10h10M4 14h16M10 18h10',
  image: 'M4 5h16v14H4zM4 16l4.5-4.5 3.5 3.5 2.5-2.5L20 18M15 9.5h.01',
  video: 'M4 6h12v12H4zM16 10l4-2.5v9L16 14',
  youtube: 'M3.5 8.5c.2-1.6 1.3-2.6 2.9-2.7C8 5.7 10 5.6 12 5.6s4 .1 5.6.2c1.6.1 2.7 1.1 2.9 2.7.2 1.2.2 2.3.2 3.5s0 2.3-.2 3.5c-.2 1.6-1.3 2.6-2.9 2.7-1.6.1-3.6.2-5.6.2s-4-.1-5.6-.2c-1.6-.1-2.7-1.1-2.9-2.7-.2-1.2-.2-2.3-.2-3.5s0-2.3.2-3.5zM10.3 9.3v5.4l4.6-2.7z',
  table: 'M4 5h16v14H4zM4 10h16M4 15h16M10 5v14',
  undo: 'M9 7 5 11l4 4M5 11h9a5 5 0 0 1 0 10h-2',
  redo: 'm15 7 4 4-4 4M19 11h-9a5 5 0 0 0 0 10h2',
  color: 'M6 19 12 5l6 14M8.5 13.5h7',
  highlight: 'm9 15-3 3h5l7.5-7.5-3.5-3.5L8 14.5zM14 8l3.5 3.5',
  x: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  up: 'M12 19V5M6 11l6-6 6 6',
  down: 'M12 5v14M6 13l6 6 6-6',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  refresh: 'M19 11a7 7 0 1 0-2 5.5M19 5v6h-6',
  copy: 'M9 9h10v10H9zM5 15V5h10',
  external: 'M14 5h5v5M19 5l-8 8M17 14v5H5V7h5',
  search: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM15.5 15.5 20 20',
  heading: 'M6 5v14M18 5v14M6 12h12',
  rowAdd: 'M4 5h16v6H4zM12 15v6M9 18h6',
  colAdd: 'M5 4h6v16H5zM15 12h6M18 9v6',
  rowDel: 'M4 5h16v6H4zM9 18h6',
  colDel: 'M5 4h6v16H5zM15 12h6',
  grip: 'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
  check: 'm5 12 4.5 4.5L19 7',
  vault: 'M4 6h16v13H4zM4 10h16M10 14h4'
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] || P.x} />
    </svg>
  );
}
