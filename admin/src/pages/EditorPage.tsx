import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, uploadFile, type Page, type PageSummary, type VaultMod } from '../api';
import { copyText, formatDate, formatWhen, Icon, Link, Modal, navigate, setNavigationBlocker, useSession, useToast } from '../lib';
import { RichEditor } from '../editor/RichEditor';
import { VaultPicker } from '../components/VaultPicker';

type Form = {
  title: string;
  slug: string;
  kind: 'mod' | 'group';
  status: 'draft' | 'published';
  summary: string;
  credits: string;
  tags: string;
  versionLabel: string;
  modTypeSetting: string;
  ownIcon: string;
  vaultModId: number | null;
  featured: boolean;
  ownerId: number | null;
  members: { id: number; title: string; icon: string; status: string }[];
  bodyJson: any;
  bodyHtml: string;
};

const toForm = (p: Page): Form => ({
  title: p.title, slug: p.slug, kind: p.kind, status: p.status, summary: p.summary,
  credits: p.credits, tags: p.tags, versionLabel: p.versionLabel, modTypeSetting: p.modTypeSetting,
  ownIcon: p.ownIcon, vaultModId: p.vaultModId, featured: p.featured, ownerId: p.ownerId,
  members: p.members, bodyJson: p.bodyJson, bodyHtml: p.bodyHtml
});

export function EditorPage({ id }: { id: number }) {
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api.get<{ page: Page }>(`/pages/${id}`).then((r) => setPage(r.page)).catch((e) => setError(e.message));
  }, [id]);
  if (error) return <div className="narrow"><h1>Can't open this page</h1><p>{error}</p><p><Link to="/admin">Back to your pages</Link></p></div>;
  if (!page) return null;
  return <EditorForm initial={page} />;
}

function EditorForm({ initial }: { initial: Page }) {
  const { user } = useSession();
  const toast = useToast();
  const [page, setPage] = useState(initial);
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [slugIssue, setSlugIssue] = useState<string | null>(null);
  const [dialog, setDialog] = useState<null | 'vault' | 'members' | 'delete'>(null);
  const [users, setUsers] = useState<{ id: number; displayName: string }[]>([]);
  const isAdmin = user!.role === 'admin';
  const origin = location.origin;

  const editSeq = useRef(0);
  const set = useCallback(<K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
    editSeq.current++;
  }, []);

  useEffect(() => {
    if (isAdmin) api.get<{ users: { id: number; displayName: string }[] }>('/users').then((r) => setUsers(r.users)).catch(() => {});
  }, [isAdmin]);

  // Warn before leaving with unsaved changes.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => { if (dirtyRef.current) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('beforeunload', before);
    setNavigationBlocker(() => !dirtyRef.current || window.confirm('You have unsaved changes. Leave without saving?'));
    return () => { window.removeEventListener('beforeunload', before); setNavigationBlocker(null); };
  }, []);

  const save = async (status: Form['status'] = form.status) => {
    if (saving) return;
    setSaving(true);
    const seqAtSave = editSeq.current;
    try {
      const body = { ...form, status, members: form.members.map((m) => m.id) };
      const res = await api.put<{ page: Page; vaultError: string | null }>(`/pages/${page.id}`, body);
      setPage(res.page);
      setForm((f) => ({ ...f, status: res.page.status, slug: res.page.slug }));
      if (editSeq.current === seqAtSave) setDirty(false);
      const verb = status === 'published' && page.status !== 'published' ? 'Published' : status === 'draft' && page.status === 'published' ? 'Unpublished' : 'Saved';
      toast.show(verb);
      if (res.vaultError) toast.show(`Saved, but the vault data couldn't be loaded: ${res.vaultError}`, 'error');
    } catch (e: any) {
      toast.show(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };
  const saveRef = useRef(save);
  saveRef.current = save;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const checkSlug = async (slug: string) => {
    if (!slug) { setSlugIssue('Enter an address.'); return; }
    try {
      const r = await api.get<{ ok: boolean; problem: string | null; suggestion: string | null }>(`/slug-check?slug=${encodeURIComponent(slug)}&id=${page.id}`);
      setSlugIssue(r.ok ? null : `${r.problem}${r.suggestion ? ` Free: ${r.suggestion}` : ''}`);
    } catch { /* ignore */ }
  };

  const vault = form.vaultModId === page.vaultModId ? page.vault : null;
  const pendingVault = form.vaultModId !== page.vaultModId;
  const iconSrc = form.ownIcon || (vault?.thumbnail ?? '');
  const publicUrl = `${origin}/${page.slug}`;

  const refreshVault = async () => {
    try {
      const r = await api.post<{ page: Page }>(`/pages/${page.id}/vault-refresh`);
      setPage((p) => ({ ...p, vault: r.page.vault, vaultCheckedAt: r.page.vaultCheckedAt, icon: r.page.icon, version: r.page.version }));
      toast.show('Vault data updated');
    } catch (e: any) {
      toast.show(e.message, 'error');
    }
  };

  const [pendingVaultMod, setPendingVaultMod] = useState<VaultMod | null>(null);

  return (
    <div className="editor-layout">
      <div className="editor-main">
        <div className="crumb-row">
          <Link to="/admin">‹ Pages</Link>
          {page.status === 'published' && <a href={`/${page.slug}`} target="_blank" rel="noopener">View page <Icon name="external" size={14} /></a>}
          {page.status === 'draft' && <a href={`/${page.slug}`} target="_blank" rel="noopener">Preview <Icon name="external" size={14} /></a>}
        </div>

        <input
          className="title-input"
          value={form.title}
          onChange={(e) => set('title', e.target.value)}
          placeholder={form.kind === 'group' ? 'Group name' : 'Mod name'}
          aria-label="Title"
          maxLength={120}
        />

        <div className="slug-row">
          <label className="slug-field">
            <span className="slug-prefix">{location.host}/</span>
            <input
              value={form.slug}
              aria-label="Page address"
              onChange={(e) => { set('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-')); setSlugIssue(null); }}
              onBlur={(e) => checkSlug(e.target.value)}
              maxLength={80}
            />
          </label>
          <button type="button" className="btn btn-small" onClick={async () => { await copyText(publicUrl); toast.show('Link copied'); }}>
            <Icon name="copy" size={15} /> Copy link
          </button>
        </div>
        {slugIssue ? <p className="error small">{slugIssue}</p> : form.slug !== page.slug ? (
          <p className="hint small">The old address /{page.slug} keeps working and leads here after you save.</p>
        ) : (
          <p className="hint small">Put this link in your mod's vault description.</p>
        )}

        <label className="field">
          <span>Short description</span>
          <textarea
            rows={2}
            value={form.summary}
            onChange={(e) => set('summary', e.target.value)}
            maxLength={300}
            placeholder="One or two sentences. Shown under the title, on mod cards and in link previews on Discord."
          />
          <small className="count">{form.summary.length}/300</small>
        </label>

        <RichEditor
          initialJson={initial.bodyJson}
          initialHtml={initial.bodyHtml}
          onChange={(json, html) => { setForm((f) => ({ ...f, bodyJson: json, bodyHtml: html })); setDirty(true); editSeq.current++; }}
        />
      </div>

      <aside className="editor-side" aria-label="Page settings">
        <section className="panel panel-publish">
          <div className="publish-state">
            <span className={`chip ${form.status === 'published' ? 'chip-ok' : 'chip-draft'}`}>{form.status === 'published' ? 'Published' : 'Draft'}</span>
            <span className="hint small">{dirty ? 'Unsaved changes' : `Saved ${formatWhen(page.editedAt)}`}</span>
          </div>
          {form.status === 'published' ? (
            <div className="btn-stack">
              <button type="button" className="btn btn-primary btn-block" disabled={saving || !dirty} onClick={() => save('published')}>Save changes</button>
              <button type="button" className="btn btn-quiet btn-block" disabled={saving} onClick={() => save('draft')}>Unpublish</button>
            </div>
          ) : (
            <div className="btn-stack">
              <button type="button" className="btn btn-primary btn-block" disabled={saving} onClick={() => save('published')}>Publish</button>
              <button type="button" className="btn btn-block" disabled={saving || !dirty} onClick={() => save('draft')}>Save draft</button>
            </div>
          )}
          <p className="hint small">Ctrl+S saves. Drafts are only visible to editors.</p>
        </section>

        <section className="panel">
          <h3>Page type</h3>
          <div className="seg seg-full" role="radiogroup" aria-label="Page type">
            <button type="button" role="radio" aria-checked={form.kind === 'mod'} onClick={() => set('kind', 'mod')}>Mod</button>
            <button type="button" role="radio" aria-checked={form.kind === 'group'} onClick={() => set('kind', 'group')}>Group of mods</button>
          </div>
        </section>

        {form.kind === 'group' && (
          <section className="panel">
            <h3>Mods in this group</h3>
            {form.members.length === 0 && <p className="hint small">No mods yet. Add the pages of the mods this group contains.</p>}
            <ol className="members" role="list">
              {form.members.map((m, i) => (
                <li key={m.id}>
                  {m.icon ? <img src={m.icon} alt="" /> : <span className="thumb-blank" />}
                  <span className="member-title">{m.title}{m.status !== 'published' && <em> (draft)</em>}</span>
                  <button type="button" className="icon-btn" aria-label={`Move ${m.title} up`} disabled={i === 0}
                    onClick={() => { const a = [...form.members]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set('members', a); }}><Icon name="up" size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Move ${m.title} down`} disabled={i === form.members.length - 1}
                    onClick={() => { const a = [...form.members]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; set('members', a); }}><Icon name="down" size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Remove ${m.title}`}
                    onClick={() => set('members', form.members.filter((x) => x.id !== m.id))}><Icon name="x" size={15} /></button>
                </li>
              ))}
            </ol>
            <button type="button" className="btn btn-small" onClick={() => setDialog('members')}><Icon name="plus" size={15} /> Add mods</button>
          </section>
        )}

        <section className="panel">
          <h3>FAF vault</h3>
          {form.vaultModId ? (
            <>
              {vault ? (
                <div className="vault-card">
                  {vault.thumbnail ? <img src={vault.thumbnail} alt="" /> : <span className="thumb-blank" />}
                  <div>
                    <strong>{vault.name}</strong>
                    <span>{vault.type === 'SIM' ? 'Sim mod' : 'UI mod'}, version {vault.version}</span>
                    <span>Released {formatDate(vault.updated)}</span>
                  </div>
                </div>
              ) : pendingVault && pendingVaultMod ? (
                <div className="vault-card">
                  {pendingVaultMod.thumbnail ? <img src={pendingVaultMod.thumbnail} alt="" /> : <span className="thumb-blank" />}
                  <div><strong>{pendingVaultMod.name}</strong><span>Loads after you save</span></div>
                </div>
              ) : (
                <p className="hint small">Linked to vault mod {form.vaultModId}. Its data couldn't be loaded yet.</p>
              )}
              <p className="hint small">Version, type, icon and release date come from the vault and update by themselves every 30 minutes.</p>
              <div className="btn-row">
                {!pendingVault && <button type="button" className="btn btn-small" onClick={refreshVault}><Icon name="refresh" size={15} /> Update now</button>}
                <button type="button" className="btn btn-small" onClick={() => setDialog('vault')}>Change</button>
                <button type="button" className="btn btn-small btn-quiet" onClick={() => { set('vaultModId', null); setPendingVaultMod(null); }}>Unlink</button>
              </div>
            </>
          ) : (
            <>
              <p className="hint small">Link the vault mod and the page shows its version, icon and release date, always up to date, plus a download button.</p>
              <button type="button" className="btn btn-small" onClick={() => setDialog('vault')}><Icon name="vault" size={15} /> Link a vault mod</button>
            </>
          )}
        </section>

        <section className="panel">
          <h3>Icon</h3>
          <div className="icon-edit">
            {iconSrc ? <img src={iconSrc} alt="" /> : <span className="thumb-blank big">{form.title.slice(0, 1)}</span>}
            <div className="btn-stack">
              <IconUpload onDone={(url) => set('ownIcon', url)} />
              {form.ownIcon && (
                <button type="button" className="btn btn-small btn-quiet" onClick={() => set('ownIcon', '')}>
                  {vault?.thumbnail ? 'Use the vault icon' : 'Remove icon'}
                </button>
              )}
            </div>
          </div>
          <p className="hint small">{form.ownIcon ? 'Your own icon.' : vault?.thumbnail ? 'Showing the vault icon. Upload one to replace it.' : 'Square images work best.'}</p>
        </section>

        <section className="panel">
          <h3>Details</h3>
          {form.kind === 'mod' && (
            <>
              <label className="field">
                <span>Type</span>
                {vault ? (
                  <input value={vault.type === 'SIM' ? 'Sim mod (from the vault)' : 'UI mod (from the vault)'} disabled />
                ) : (
                  <select value={form.modTypeSetting} onChange={(e) => set('modTypeSetting', e.target.value)}>
                    <option value="">Not set</option>
                    <option value="UI">UI mod</option>
                    <option value="SIM">Sim mod</option>
                  </select>
                )}
              </label>
              <label className="field">
                <span>Version</span>
                {vault ? (
                  <input value={`${vault.version} (from the vault)`} disabled />
                ) : (
                  <input value={form.versionLabel} onChange={(e) => set('versionLabel', e.target.value)} maxLength={40} placeholder="e.g. 3" />
                )}
              </label>
            </>
          )}
          <label className="field">
            <span>Credits</span>
            <input value={form.credits} onChange={(e) => set('credits', e.target.value)} maxLength={200} placeholder="e.g. Based on Supreme Score Board 2 by HUSSAR" />
          </label>
          <label className="field">
            <span>Tags</span>
            <input value={form.tags} onChange={(e) => set('tags', e.target.value)} maxLength={200} placeholder="e.g. Hotkeys, Economy, Observers" />
            <small>Separate with commas. Visitors can search for them.</small>
          </label>
        </section>

        {isAdmin && (
          <section className="panel">
            <h3>Admin</h3>
            <label className="check">
              <input type="checkbox" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} />
              <span>Show first on the home page</span>
            </label>
            <label className="field">
              <span>Owner</span>
              <select value={form.ownerId ?? ''} onChange={(e) => set('ownerId', Number(e.target.value))}>
                {users.map((u) => <option key={u.id} value={u.id}>{u.displayName}</option>)}
              </select>
              <small>The owner is shown as the author and can edit the page.</small>
            </label>
          </section>
        )}

        <section className="panel panel-danger">
          <button type="button" className="btn btn-small btn-danger" onClick={() => setDialog('delete')}><Icon name="trash" size={15} /> Delete page</button>
        </section>
      </aside>

      {dialog === 'vault' && (
        <Modal title="Link a vault mod" onClose={() => setDialog(null)} wide>
          <VaultPicker
            pickLabel="Link"
            currentPageSlug={page.slug}
            onPick={(m) => {
              set('vaultModId', m.id);
              setPendingVaultMod(m);
              if (!form.title.trim()) set('title', m.name);
              setDialog(null);
            }}
          />
        </Modal>
      )}
      {dialog === 'members' && (
        <MemberPicker
          exclude={[page.id, ...form.members.map((m) => m.id)]}
          onAdd={(p) => set('members', [...form.members, { id: p.id, title: p.title, icon: p.icon, status: p.status }])}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === 'delete' && (
        <Modal title="Delete this page?" onClose={() => setDialog(null)}>
          <p>"{page.title}" and its address /{page.slug} will be gone. Links to it will show "Nothing here". Uploaded images stay on the server.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-danger" onClick={async () => {
              try {
                await api.del(`/pages/${page.id}`);
                setDirty(false);
                dirtyRef.current = false;
                toast.show('Page deleted');
                navigate('/admin', true);
              } catch (e: any) { toast.show(e.message, 'error'); }
            }}>Delete page</button>
            <button type="button" className="btn" onClick={() => setDialog(null)}>Keep it</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function IconUpload({ onDone }: { onDone: (url: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <>
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? 'Uploading…' : 'Upload icon'}
      </button>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        setBusy(true);
        try {
          const up = await uploadFile(f);
          if (up.kind !== 'image') throw new Error('The icon must be an image.');
          onDone(up.url);
        } catch (err: any) {
          toast.show(err.message, 'error');
        } finally {
          setBusy(false);
        }
      }} />
    </>
  );
}

function MemberPicker({ exclude, onAdd, onClose }: { exclude: number[]; onAdd: (p: PageSummary) => void; onClose: () => void }) {
  const [pages, setPages] = useState<PageSummary[] | null>(null);
  const [q, setQ] = useState('');
  const [added, setAdded] = useState<number[]>([]);
  useEffect(() => { api.get<{ pages: PageSummary[] }>('/pages').then((r) => setPages(r.pages)); }, []);
  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return (pages || [])
      .filter((p) => p.kind === 'mod' && !exclude.includes(p.id) && !added.includes(p.id))
      .filter((p) => words.every((w) => `${p.title} ${p.ownerName}`.toLowerCase().includes(w)));
  }, [pages, q, exclude, added]);
  return (
    <Modal title="Add mods to the group" onClose={onClose} wide>
      <span className="input-icon">
        <Icon name="search" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a mod page" autoFocus aria-label="Find a mod page" />
      </span>
      <ul className="vault-results" role="list">
        {shown.map((p) => (
          <li key={p.id}>
            {p.icon ? <img src={p.icon} alt="" width="48" height="48" /> : <span className="thumb-blank" />}
            <div className="vault-result-text">
              <strong>{p.title}</strong>
              <span>by {p.ownerName}{p.status !== 'published' ? ', draft' : ''}</span>
            </div>
            <button type="button" className="btn btn-small" onClick={() => { onAdd(p); setAdded((a) => [...a, p.id]); }}>Add</button>
          </li>
        ))}
        {pages && !shown.length && <li className="hint">No more mod pages to add. Make a page for each mod first.</li>}
      </ul>
      <div className="form-actions"><button type="button" className="btn btn-primary" onClick={onClose}>Done</button></div>
    </Modal>
  );
}
