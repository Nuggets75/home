import { StrictMode, useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api, type Session, type User } from './api';
import { Link, navigate, SessionContext, ToastProvider, usePath, useSession } from './lib';
import { Login, TokenForm } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { EditorPage } from './pages/EditorPage';
import { HomeSettings } from './pages/HomeSettings';
import { People } from './pages/People';
import { Sections } from './pages/Sections';
import { Account } from './pages/Account';
import './styles.css';

function Shell({ children }: { children: React.ReactNode }) {
  const { user, setUser } = useSession();
  const path = usePath();
  const isAdmin = user?.role === 'admin';
  const tab = (to: string, label: string, match: (p: string) => boolean) => (
    <Link to={to} aria-current={match(path) ? 'page' : undefined}>{label}</Link>
  );
  return (
    <div className="app">
      <header className="bar">
        <div className="bar-inner">
          <Link to="/admin" className="bar-brand">
            <img src="/assets/logo.svg" alt="" width="30" height="30" />
            <span>Doodlepros <em>editor</em></span>
          </Link>
          <nav className="bar-nav" aria-label="Editor">
            {tab('/admin', 'Pages', (p) => p === '/admin' || p.startsWith('/admin/pages'))}
            {isAdmin && tab('/admin/sections', 'Sections', (p) => p === '/admin/sections')}
            {isAdmin && tab('/admin/home', 'Home page', (p) => p === '/admin/home')}
            {isAdmin && tab('/admin/people', 'People', (p) => p === '/admin/people')}
            {tab('/admin/account', 'Account', (p) => p === '/admin/account')}
          </nav>
          <div className="bar-end">
            <a href="/" target="_blank" rel="noopener">View site</a>
            <span className="bar-user">{user?.displayName}</span>
            <button
              type="button"
              className="btn btn-quiet"
              onClick={async () => {
                await api.post('/logout').catch(() => {});
                setUser(null);
                navigate('/admin/login', true);
              }}
            >
              Log out
            </button>
          </div>
        </div>
      </header>
      <main className="main">{children}</main>
    </div>
  );
}

function Routes() {
  const path = usePath();
  const { user, needsSetup } = useSession();

  const m = (re: RegExp) => path.match(re);
  let r: RegExpMatchArray | null;

  if ((r = m(/^\/admin\/setup\/([^/]+)$/))) return <TokenForm purpose="setup" token={r[1]} />;
  if ((r = m(/^\/admin\/invite\/([^/]+)$/))) return <TokenForm purpose="invite" token={r[1]} />;
  if ((r = m(/^\/admin\/reset\/([^/]+)$/))) return <TokenForm purpose="reset" token={r[1]} />;

  if (!user) return <Login needsSetup={needsSetup} />;
  if (path === '/admin/login') { navigate('/admin', true); return null; }

  let page: React.ReactNode;
  if (path === '/admin' || path === '/admin/') page = <Dashboard />;
  else if ((r = m(/^\/admin\/pages\/(\d+)$/))) page = <EditorPage key={r[1]} id={Number(r[1])} />;
  else if (path === '/admin/sections' && user.role === 'admin') page = <Sections />;
  else if (path === '/admin/home' && user.role === 'admin') page = <HomeSettings />;
  else if (path === '/admin/people' && user.role === 'admin') page = <People />;
  else if (path === '/admin/account') page = <Account />;
  else page = (
    <div className="narrow">
      <h1>Nothing here</h1>
      <p><Link to="/admin">Back to your pages</Link></p>
    </div>
  );
  return <Shell>{page}</Shell>;
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setSession(await api.get<Session>('/session'));
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  if (error) return <div className="narrow"><h1>Can't reach the server</h1><p>{error}</p></div>;
  if (!session) return null;

  const setUser = (user: User | null) => setSession((s) => (s ? { ...s, user, needsSetup: user ? false : s.needsSetup } : s));
  return (
    <SessionContext.Provider value={{ ...session, setUser, refresh }}>
      <ToastProvider>
        <Routes />
      </ToastProvider>
    </SessionContext.Provider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
