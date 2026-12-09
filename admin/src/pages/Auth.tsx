import { useEffect, useState } from 'react';
import { api, type User } from '../api';
import { Link, navigate, useSession } from '../lib';

function AuthFrame({ title, children, lede }: { title: string; lede?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="auth">
      <div className="auth-card">
        <img src="/assets/logo.svg" alt="" width="56" height="56" />
        <h1>{title}</h1>
        {lede && <p className="auth-lede">{lede}</p>}
        {children}
      </div>
    </div>
  );
}

export function Login({ needsSetup }: { needsSetup: boolean }) {
  const { setUser } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (location.pathname !== '/admin/login') history.replaceState(null, '', '/admin/login' + (location.pathname !== '/admin' ? `?next=${encodeURIComponent(location.pathname)}` : ''));
  }, []);

  if (needsSetup) {
    return (
      <AuthFrame title="Set up the editor">
        <p>There is no admin account yet. The container printed a one-time setup link to its log when it started. Open the container log (in Dockhand: the container's Logs tab) and follow that link.</p>
      </AuthFrame>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { user } = await api.post<{ user: User }>('/login', { username, password });
      setUser(user);
      const next = new URLSearchParams(location.search).get('next');
      navigate(next && next.startsWith('/admin') ? next : '/admin', true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame title="Editor login" lede="For DP members who write mod pages.">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>Username</span>
          <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
        </label>
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>{busy ? 'Logging in…' : 'Log in'}</button>
        <p className="hint">Forgot your password? Ask an admin for a reset link.</p>
      </form>
    </AuthFrame>
  );
}

type Purpose = 'setup' | 'invite' | 'reset';

export function TokenForm({ purpose, token }: { purpose: Purpose; token: string }) {
  const { setUser } = useSession();
  const [state, setState] = useState<{ valid: boolean; role?: string; username?: string } | null>(null);
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<{ valid: boolean; role?: string; username?: string }>(`/links/${purpose}/${encodeURIComponent(token)}`)
      .then(setState)
      .catch(() => setState({ valid: false }));
  }, [purpose, token]);

  if (!state) return null;

  if (!state.valid) {
    return (
      <AuthFrame title="This link doesn't work">
        <p>It has expired or was already used. {purpose === 'setup' ? 'Restart the container to print a new setup link, if no admin account exists yet.' : 'Ask an admin for a new one.'}</p>
        <p><Link to="/admin">Go to the login</Link></p>
      </AuthFrame>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password !== password2) { setError("The two passwords don't match."); return; }
    setBusy(true);
    try {
      const path = purpose === 'setup' ? '/setup' : purpose === 'invite' ? '/invite/accept' : '/reset';
      const body = purpose === 'reset' ? { token, password } : { token, username, displayName, password };
      const { user } = await api.post<{ user: User }>(path, body);
      setUser(user);
      navigate('/admin', true);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const titles: Record<Purpose, string> = {
    setup: 'Create the admin account',
    invite: 'Create your editor account',
    reset: 'Choose a new password'
  };
  const ledes: Record<Purpose, React.ReactNode> = {
    setup: 'This account can do everything: write pages, invite editors and change the home page.',
    invite: state.role === 'admin'
      ? "You're invited as an admin: you can edit everything on the site, including accounts."
      : "You're invited as an editor on the Doodlepros site: mod pages, sections and the home page.",
    reset: <>For the account <strong>{state.username}</strong>.</>
  };

  return (
    <AuthFrame title={titles[purpose]} lede={ledes[purpose]}>
      <form className="form" onSubmit={submit}>
        {purpose !== 'reset' && (
          <>
            <label className="field">
              <span>Username</span>
              <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={2} maxLength={32} pattern="[A-Za-z0-9_.\-]+" autoFocus />
              <small>For logging in. Letters, digits, dots, dashes, underscores.</small>
            </label>
            <label className="field">
              <span>Display name</span>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} placeholder={username || 'Your FAF name'} />
              <small>Shown on your pages as "by {displayName || username || 'name'}".</small>
            </label>
          </>
        )}
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} autoFocus={purpose === 'reset'} />
          <small>At least 10 characters.</small>
        </label>
        <label className="field">
          <span>Password again</span>
          <input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} required minLength={10} />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Saving…' : purpose === 'reset' ? 'Save new password' : 'Create account'}
        </button>
      </form>
    </AuthFrame>
  );
}
