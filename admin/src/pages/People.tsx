import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import { copyText, formatDate, formatWhen, Icon, Modal, useSession, useToast } from '../lib';

type Person = {
  id: number; username: string; displayName: string; role: 'admin' | 'editor';
  disabled: boolean; createdAt: number; lastLogin: number | null; pages: number;
};
type Invite = { id: string; role: string; note: string; createdAt: number; expiresAt: number };

export function People() {
  const { user } = useSession();
  const toast = useToast();
  const [people, setPeople] = useState<Person[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [role, setRole] = useState<'editor' | 'admin'>('editor');
  const [note, setNote] = useState('');
  const [link, setLink] = useState<{ url: string; title: string; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Person | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api.get<{ users: Person[]; invites: Invite[] }>('/users');
      setPeople(r.users);
      setInvites(r.invites);
    } catch (e: any) { toast.show(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    try { await fn(); if (done) toast.show(done); await load(); } catch (e: any) { toast.show(e.message, 'error'); }
  };

  return (
    <div className="narrow wider">
      <div className="page-head"><h1>People</h1></div>

      <section className="panel panel-flat">
        <h2 className="sub-head first">Invite someone</h2>
        <p className="hint">You get a link to send them, for example on Discord. It works once and for 7 days. They pick their own username and password.</p>
        <form className="invite-form" onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api.post<{ url: string }>('/invites', { role, note });
            setLink({ url: r.url, title: 'Invite link', text: `Send this to ${note || 'them'}. It works once, for 7 days.` });
            setNote('');
            load();
          } catch (err: any) { toast.show(err.message, 'error'); }
        }}>
          <label className="field">
            <span>Who is it for?</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={60} placeholder="e.g. Deli" />
          </label>
          <label className="field">
            <span>Role</span>
            <select value={role} onChange={(e) => setRole(e.target.value as 'editor' | 'admin')}>
              <option value="editor">Editor: writes and edits their own pages</option>
              <option value="admin">Admin: everything, including accounts</option>
            </select>
          </label>
          <button className="btn btn-primary">Make invite link</button>
        </form>

        {invites.length > 0 && (
          <>
            <h3 className="mini-head">Unused invites</h3>
            <ul className="simple-list" role="list">
              {invites.map((i) => (
                <li key={i.id}>
                  <span>{i.note || 'No note'} <span className="hint">({i.role}, valid until {formatDate(i.expiresAt)})</span></span>
                  <button type="button" className="btn btn-small btn-quiet" onClick={() => act(() => api.del(`/invites/${i.id}`), 'Invite withdrawn')}>Withdraw</button>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <h2 className="sub-head">Accounts</h2>
      <div className="table-scroll">
        <table className="people">
          <thead>
            <tr><th>Name</th><th>Role</th><th>Pages</th><th>Last login</th><th><span className="sr">Actions</span></th></tr>
          </thead>
          <tbody>
            {people.map((p) => {
              const me = p.id === user!.id;
              return (
                <tr key={p.id} className={p.disabled ? 'is-hidden' : ''}>
                  <td>
                    <strong>{p.displayName}</strong>
                    <span className="hint"> @{p.username}{me ? ' (you)' : ''}{p.disabled ? ', blocked' : ''}</span>
                  </td>
                  <td>
                    <select value={p.role} disabled={me} aria-label={`Role of ${p.displayName}`}
                      onChange={(e) => act(() => api.patch(`/users/${p.id}`, { role: e.target.value }), 'Role changed')}>
                      <option value="editor">Editor</option>
                      <option value="admin">Admin</option>
                    </select>
                  </td>
                  <td>{p.pages}</td>
                  <td>{formatWhen(p.lastLogin)}</td>
                  <td><div className="actions-cell">
                    <button type="button" className="btn btn-small" onClick={async () => {
                      try {
                        const r = await api.post<{ url: string }>(`/users/${p.id}/reset-link`);
                        setLink({ url: r.url, title: `Password link for ${p.displayName}`, text: 'Send this to them. It lets them choose a new password, works once and for 2 days.' });
                      } catch (e: any) { toast.show(e.message, 'error'); }
                    }}>Password link</button>
                    {!me && (
                      <button type="button" className="btn btn-small btn-quiet"
                        onClick={() => act(() => api.patch(`/users/${p.id}`, { disabled: !p.disabled }), p.disabled ? 'Unblocked' : 'Blocked')}>
                        {p.disabled ? 'Unblock' : 'Block'}
                      </button>
                    )}
                    {!me && (
                      <button type="button" className="icon-btn" aria-label={`Delete ${p.displayName}`} onClick={() => setConfirmDelete(p)}><Icon name="trash" size={16} /></button>
                    )}
                  </div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint small">Blocked accounts can't log in, and their pages stay online.</p>

      {link && (
        <Modal title={link.title} onClose={() => setLink(null)}>
          <p>{link.text}</p>
          <div className="link-box">
            <input readOnly value={link.url} onFocus={(e) => e.target.select()} aria-label="Link" />
            <button type="button" className="btn btn-primary" onClick={async () => { await copyText(link.url); toast.show('Link copied'); }}>
              <Icon name="copy" size={16} /> Copy
            </button>
          </div>
          <p className="hint small">This link is only shown now. If it gets lost, make a new one.</p>
        </Modal>
      )}

      {confirmDelete && (
        <Modal title={`Delete ${confirmDelete.displayName}'s account?`} onClose={() => setConfirmDelete(null)}>
          <p>They can't log in anymore. Their {confirmDelete.pages} {confirmDelete.pages === 1 ? 'page moves' : 'pages move'} to you and {confirmDelete.pages === 1 ? 'stays' : 'stay'} online. To keep the account but stop logins, block it instead.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-danger" onClick={() => { const p = confirmDelete; setConfirmDelete(null); act(() => api.del(`/users/${p.id}`), 'Account deleted'); }}>Delete account</button>
            <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>Keep it</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
