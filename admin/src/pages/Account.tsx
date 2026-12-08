import { useState } from 'react';
import { api, type User } from '../api';
import { useSession, useToast } from '../lib';

export function Account() {
  const { user, setUser } = useSession();
  const toast = useToast();
  const [name, setName] = useState(user!.displayName);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [error, setError] = useState('');

  return (
    <div className="narrow">
      <div className="page-head"><h1>Account</h1></div>
      <p className="hint">Logged in as @{user!.username}, {user!.role === 'admin' ? 'admin' : 'editor'}.</p>

      <form className="form panel panel-flat" onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await api.patch<{ user: User }>('/me', { displayName: name });
          setUser(r.user);
          toast.show('Name saved');
        } catch (err: any) { toast.show(err.message, 'error'); }
      }}>
        <h2 className="sub-head first">Display name</h2>
        <label className="field">
          <span>Shown on your pages as "by …"</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} required />
        </label>
        <div className="form-actions"><button className="btn btn-primary" disabled={name.trim() === user!.displayName}>Save name</button></div>
      </form>

      <form className="form panel panel-flat" onSubmit={async (e) => {
        e.preventDefault();
        setError('');
        if (next !== next2) { setError("The two new passwords don't match."); return; }
        try {
          await api.post('/me/password', { current, next });
          setCurrent(''); setNext(''); setNext2('');
          toast.show('Password changed. Other devices are logged out.');
        } catch (err: any) { setError(err.message); }
      }}>
        <h2 className="sub-head first">Password</h2>
        <label className="field"><span>Current password</span><input type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required /></label>
        <label className="field"><span>New password</span><input type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} required minLength={10} /><small>At least 10 characters.</small></label>
        <label className="field"><span>New password again</span><input type="password" autoComplete="new-password" value={next2} onChange={(e) => setNext2(e.target.value)} required minLength={10} /></label>
        {error && <p className="error">{error}</p>}
        <div className="form-actions"><button className="btn btn-primary">Change password</button></div>
      </form>
    </div>
  );
}
