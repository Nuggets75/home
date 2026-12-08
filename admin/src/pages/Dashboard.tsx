import { useEffect, useMemo, useState } from 'react';
import { api, type Page, type PageSummary } from '../api';
import { formatWhen, Icon, Link, Modal, navigate, useSession } from '../lib';
import { VaultPicker } from '../components/VaultPicker';

export function Dashboard() {
  const { user } = useSession();
  const [pages, setPages] = useState<PageSummary[] | null>(null);
  const [error, setError] = useState('');
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [q, setQ] = useState('');
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api.get<{ pages: PageSummary[] }>('/pages').then((r) => setPages(r.pages)).catch((e) => setError(e.message));
  }, []);

  const shown = useMemo(() => {
    if (!pages) return [];
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return pages
      .filter((p) => scope === 'all' || p.ownerId === user!.id)
      .filter((p) => words.every((w) => `${p.title} ${p.slug} ${p.ownerName}`.toLowerCase().includes(w)));
  }, [pages, scope, q, user]);

  const mineCount = pages?.filter((p) => p.ownerId === user!.id).length ?? 0;

  return (
    <div className="wide">
      <div className="page-head">
        <h1>Pages</h1>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Icon name="plus" /> New page
        </button>
      </div>

      <div className="toolbar-row">
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={scope === 'mine'} onClick={() => setScope('mine')}>Mine ({mineCount})</button>
          <button type="button" role="tab" aria-selected={scope === 'all'} onClick={() => setScope('all')}>
            {user!.role === 'admin' ? `Everyone (${pages?.length ?? 0})` : 'Everyone'}
          </button>
        </div>
        <span className="input-icon grow">
          <Icon name="search" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a page" aria-label="Find a page" />
        </span>
      </div>

      {error && <p className="error">{error}</p>}
      {pages && !shown.length && (
        <div className="empty-state">
          {scope === 'mine' && !mineCount ? (
            <>
              <h2>No pages yet</h2>
              <p>Make a page for one of your mods. If it's in the FAF vault, start from there: the name, description, icon and version come along.</p>
              <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}><Icon name="plus" /> New page</button>
            </>
          ) : (
            <p>No page matches "{q}".</p>
          )}
        </div>
      )}

      {shown.length > 0 && (
        <ul className="page-list" role="list">
          {shown.map((p) => (
            <li key={p.id}>
              <PageRow p={p} />
            </li>
          ))}
        </ul>
      )}

      {creating && <NewPageDialog onClose={() => setCreating(false)} />}
    </div>
  );
}

function PageRow({ p }: { p: PageSummary }) {
  const inner = (
    <>
      {p.icon ? <img className="row-icon" src={p.icon} alt="" /> : <span className="row-icon row-icon-blank">{p.title.slice(0, 1)}</span>}
      <span className="row-main">
        <span className="row-title">{p.title}</span>
        <span className="row-sub">/{p.slug}</span>
      </span>
      <span className="row-meta">
        <span className={`chip ${p.status === 'published' ? 'chip-ok' : 'chip-draft'}`}>{p.status === 'published' ? 'Published' : 'Draft'}</span>
        {p.kind === 'group' && <span className="chip">Group</span>}
        {p.featured && <span className="chip">Featured</span>}
      </span>
      <span className="row-owner">{p.ownerName}</span>
      <span className="row-date">{formatWhen(p.editedAt)}</span>
    </>
  );
  if (p.canEdit) return <Link to={`/admin/pages/${p.id}`} className="row">{inner}</Link>;
  return <a href={`/${p.slug}`} target="_blank" rel="noopener" className="row row-readonly" title="Opens the public page. Only its owner or an admin can edit it.">{inner}</a>;
}

function NewPageDialog({ onClose }: { onClose: () => void }) {
  const [mode, setMode] = useState<'vault' | 'blank'>('vault');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<'mod' | 'group'>('mod');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    try {
      const { page } = await api.post<{ page: Page }>('/pages', body);
      navigate(`/admin/pages/${page.id}`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="New page" onClose={onClose} wide>
      <div className="seg seg-full" role="tablist">
        <button type="button" role="tab" aria-selected={mode === 'vault'} onClick={() => setMode('vault')}>From a vault mod</button>
        <button type="button" role="tab" aria-selected={mode === 'blank'} onClick={() => setMode('blank')}>Empty page or group</button>
      </div>
      {mode === 'vault' ? (
        <>
          <p className="hint">The page starts with the mod's name, vault description and icon. Version and release date stay in sync with the vault.</p>
          <VaultPicker pickLabel="Make page" onPick={(m) => !busy && create({ vaultModId: m.id, kind: 'mod' })} />
        </>
      ) : (
        <form className="form" onSubmit={(e) => { e.preventDefault(); create({ title, kind }); }}>
          <div className="seg" role="radiogroup" aria-label="Page type">
            <button type="button" role="radio" aria-checked={kind === 'mod'} onClick={() => setKind('mod')}>Mod</button>
            <button type="button" role="radio" aria-checked={kind === 'group'} onClick={() => setKind('group')}>Group of mods</button>
          </div>
          <p className="hint">{kind === 'mod' ? 'One mod. You can link it to the vault later.' : 'A page that presents several mods together, like a mod collection. You pick the mods on the next screen.'}</p>
          <label className="field">
            <span>Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={120} autoFocus />
          </label>
          <button className="btn btn-primary" disabled={busy || !title.trim()}>Make page</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  );
}
