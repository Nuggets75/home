import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, type PageSummary } from '../api';
import { Icon, Modal, useSession, useToast } from '../lib';

type Section = {
  id: number;
  slug: string;
  title: string;
  description: string;
  mode: 'auto' | 'picked';
  ownerId: number | null;
  modType: '' | 'UI' | 'SIM';
  onHome: boolean;
  rule: string;
  count: number;
  preview: { id: number; title: string; icon: string }[];
  canEdit: boolean;
  createdByName: string;
};
type Person = { id: number; displayName: string };
type Draft = {
  id: number | null;
  title: string;
  slug: string;
  slugTouched: boolean;
  description: string;
  mode: 'auto' | 'picked';
  ownerId: number | null;
  modType: '' | 'UI' | 'SIM';
  onHome: boolean;
  picked: { id: number; title: string; icon: string; status?: string; ownerName?: string }[];
};

const slugify = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

const blank = (): Draft => ({
  id: null, title: '', slug: '', slugTouched: false, description: '',
  mode: 'auto', ownerId: null, modType: '', onHome: true, picked: []
});

export function Sections() {
  const toast = useToast();
  const { user } = useSession();
  const isAdmin = user!.role === 'admin';
  const [sections, setSections] = useState<Section[] | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Section | null>(null);

  const load = useCallback(async () => {
    try {
      const [s, u] = await Promise.all([
        api.get<{ sections: Section[] }>('/sections'),
        api.get<{ users: Person[] }>('/users')
      ]);
      setSections(s.sections);
      setPeople(u.users);
    } catch (e: any) { toast.show(e.message, 'error'); }
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const quickAdds = useMemo(() => {
    if (!sections) return [];
    const out: { label: string; body: Partial<Draft> }[] = [];
    for (const p of people) {
      if (!isAdmin && p.id !== user!.id) continue;
      const exists = sections.some((s) => s.mode === 'auto' && s.ownerId === p.id && !s.modType);
      if (!exists) out.push({ label: `Made by ${p.displayName}`, body: { title: `Made by ${p.displayName}`, mode: 'auto', ownerId: p.id, modType: '' } });
    }
    if (!sections.some((s) => s.mode === 'auto' && !s.ownerId && s.modType === 'UI')) out.push({ label: 'UI mods', body: { title: 'UI mods', mode: 'auto', modType: 'UI' } });
    if (!sections.some((s) => s.mode === 'auto' && !s.ownerId && s.modType === 'SIM')) out.push({ label: 'Sim mods', body: { title: 'Sim mods', mode: 'auto', modType: 'SIM' } });
    return out;
  }, [sections, people, isAdmin, user]);

  const move = async (i: number, d: number) => {
    if (!sections) return;
    const a = [...sections];
    [a[i], a[i + d]] = [a[i + d], a[i]];
    setSections(a);
    try { await api.post('/sections/order', { ids: a.map((s) => s.id) }); } catch (e: any) { toast.show(e.message, 'error'); load(); }
  };

  const openEdit = async (s: Section) => {
    try {
      const r = await api.get<{ section: Section & { picked: Draft['picked'] } }>(`/sections/${s.id}`);
      const x = r.section;
      setDraft({ id: x.id, title: x.title, slug: x.slug, slugTouched: true, description: x.description, mode: x.mode, ownerId: x.ownerId, modType: x.modType, onHome: x.onHome, picked: x.picked });
    } catch (e: any) { toast.show(e.message, 'error'); }
  };

  if (!sections) return null;

  return (
    <div className="narrow wider">
      <div className="page-head">
        <h1>Sections</h1>
        <a className="btn" href="/mods" target="_blank" rel="noopener">View mods <Icon name="external" size={15} /></a>
        <button type="button" className="btn btn-primary" onClick={() => setDraft(blank())}><Icon name="plus" /> New section</button>
      </div>
      <p className="hint">
        Sections sort the mods into rows on the home page and give each group its own page, like <code>/mods/made-by-deli</code>.
        Automatic sections fill themselves: a new mod by Deli shows up in "Made by Deli" on its own. Hand-picked sections hold exactly the mods you choose.
        A mod can be in several sections.
        {!isAdmin && ' You can change the sections you made. An admin sets the order on the home page.'}
      </p>

      {quickAdds.length > 0 && (
        <div className="quick-add">
          <span className="hint">Quick add:</span>
          {quickAdds.map((q) => (
            <button key={q.label} type="button" className="btn btn-small" onClick={async () => {
              try {
                await api.post('/sections', { ...q.body, onHome: true });
                toast.show(`Added "${q.label}"`);
                load();
              } catch (e: any) { toast.show(e.message, 'error'); }
            }}><Icon name="plus" size={14} /> {q.label}</button>
          ))}
        </div>
      )}

      {sections.length === 0 ? (
        <div className="empty-state">
          <h2>No sections yet</h2>
          <p>Without sections, the home page shows the newest mods in one list. Use the quick add buttons above, or make your own.</p>
        </div>
      ) : (
        <ol className="section-list" role="list">
          {sections.map((s, i) => (
            <li key={s.id}>
              {isAdmin && (
                <div className="sec-order">
                  <button type="button" className="icon-btn" aria-label={`Move ${s.title} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Move ${s.title} down`} disabled={i === sections.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={15} /></button>
                </div>
              )}
              <div className="sec-main">
                <div className="sec-title">
                  <strong>{s.title}</strong>
                  <a href={`/mods/${s.slug}`} target="_blank" rel="noopener">/mods/{s.slug}</a>
                </div>
                <span className="hint small">
                  {s.rule}. {s.count} published {s.count === 1 ? 'mod' : 'mods'}.
                  {s.createdByName ? ` Made by ${s.createdByName}.` : ''}
                </span>
                {s.preview.length > 0 && (
                  <div className="sec-preview">
                    {s.preview.map((m) => m.icon ? <img key={m.id} src={m.icon} alt={m.title} title={m.title} /> : <span key={m.id} className="thumb-blank" title={m.title}>{m.title.slice(0, 1)}</span>)}
                    {s.count > s.preview.length && <span className="hint small">+{s.count - s.preview.length}</span>}
                  </div>
                )}
              </div>
              <label className="check sec-home">
                <input type="checkbox" checked={s.onHome} disabled={!s.canEdit} onChange={async (e) => {
                  const onHome = e.target.checked;
                  setSections((all) => all!.map((x) => (x.id === s.id ? { ...x, onHome } : x)));
                  try { await api.patch(`/sections/${s.id}`, { onHome }); } catch (err: any) { toast.show(err.message, 'error'); load(); }
                }} />
                <span>On home page</span>
              </label>
              {s.canEdit ? (
                <div className="sec-actions">
                  <button type="button" className="btn btn-small" onClick={() => openEdit(s)}>Edit</button>
                  <button type="button" className="icon-btn" aria-label={`Delete ${s.title}`} onClick={() => setConfirmDelete(s)}><Icon name="trash" size={16} /></button>
                </div>
              ) : (
                <div className="sec-actions"><span className="hint small">Admin only</span></div>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="hint small">The home page shows the sections ticked "On home page", in this order. With more than one, each row shows 5 mods and links to the rest.{isAdmin ? '' : ' New sections go to the bottom until an admin moves them.'}</p>

      {draft && <SectionEditor draft={draft} people={people} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); load(); }} />}

      {confirmDelete && (
        <Modal title={`Delete "${confirmDelete.title}"?`} onClose={() => setConfirmDelete(null)}>
          <p>The section and its address /mods/{confirmDelete.slug} go away. The mods themselves stay.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-danger" onClick={async () => {
              const s = confirmDelete;
              setConfirmDelete(null);
              try { await api.del(`/sections/${s.id}`); toast.show('Section deleted'); load(); } catch (e: any) { toast.show(e.message, 'error'); }
            }}>Delete section</button>
            <button type="button" className="btn" onClick={() => setConfirmDelete(null)}>Keep it</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function SectionEditor({ draft: initial, people, onClose, onSaved }: { draft: Draft; people: Person[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [d, setD] = useState<Draft>(initial);
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  useEffect(() => { api.get<{ pages: PageSummary[] }>('/pages').then((r) => setPages(r.pages)).catch(() => {}); }, []);

  const autoMatches = useMemo(() => {
    if (d.mode !== 'auto' || (!d.ownerId && !d.modType)) return [];
    return pages.filter((p) => p.status === 'published'
      && (!d.ownerId || p.ownerId === d.ownerId)
      && (!d.modType || (p.modType || '').toUpperCase() === d.modType));
  }, [pages, d.mode, d.ownerId, d.modType]);

  const candidates = useMemo(() => {
    const chosen = new Set(d.picked.map((p) => p.id));
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    return pages.filter((p) => !chosen.has(p.id) && words.every((w) => `${p.title} ${p.ownerName}`.toLowerCase().includes(w))).slice(0, 30);
  }, [pages, d.picked, q]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const body = {
      title: d.title, slug: d.slug || slugify(d.title), description: d.description,
      mode: d.mode, ownerId: d.ownerId, modType: d.modType, onHome: d.onHome,
      picked: d.picked.map((p) => p.id)
    };
    try {
      if (d.id) await api.put(`/sections/${d.id}`, body);
      else await api.post('/sections', body);
      toast.show(d.id ? 'Section saved' : 'Section added');
      onSaved();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={d.id ? 'Edit section' : 'New section'} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="two">
          <label className="field">
            <span>Name</span>
            <input value={d.title} maxLength={60} required autoFocus placeholder="e.g. Made by Deli"
              onChange={(e) => set({ title: e.target.value, slug: d.slugTouched ? d.slug : slugify(e.target.value) })} />
          </label>
          <label className="field">
            <span>Address</span>
            <span className="slug-field">
              <span className="slug-prefix">/mods/</span>
              <input value={d.slug} maxLength={60} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'), slugTouched: true })} />
            </span>
          </label>
        </div>
        <label className="field">
          <span>Description (optional)</span>
          <input value={d.description} maxLength={200} onChange={(e) => set({ description: e.target.value })} placeholder="One line shown under the section name" />
        </label>

        <div className="field">
          <span>Which mods</span>
          <div className="seg seg-full" role="radiogroup" aria-label="Which mods">
            <button type="button" role="radio" aria-checked={d.mode === 'auto'} onClick={() => set({ mode: 'auto' })}>Automatic</button>
            <button type="button" role="radio" aria-checked={d.mode === 'picked'} onClick={() => set({ mode: 'picked' })}>Hand-picked</button>
          </div>
        </div>

        {d.mode === 'auto' ? (
          <>
            <div className="two">
              <label className="field">
                <span>Made by</span>
                <select value={d.ownerId ?? ''} onChange={(e) => set({ ownerId: e.target.value ? Number(e.target.value) : null })}>
                  <option value="">Anyone</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.displayName}</option>)}
                </select>
              </label>
              <label className="field">
                <span>Type</span>
                <select value={d.modType} onChange={(e) => set({ modType: e.target.value as Draft['modType'] })}>
                  <option value="">UI and sim mods</option>
                  <option value="UI">UI mods only</option>
                  <option value="SIM">Sim mods only</option>
                </select>
              </label>
            </div>
            <p className="hint small">
              {!d.ownerId && !d.modType
                ? 'Pick a person, a type, or both.'
                : `Right now that's ${autoMatches.length} published ${autoMatches.length === 1 ? 'mod' : 'mods'}. New ones join by themselves.`}
            </p>
          </>
        ) : (
          <div className="picked">
            <ol className="members" role="list">
              {d.picked.map((m, i) => (
                <li key={m.id}>
                  {m.icon ? <img src={m.icon} alt="" /> : <span className="thumb-blank">{m.title.slice(0, 1)}</span>}
                  <span className="member-title">{m.title}{m.status && m.status !== 'published' && <em> (draft)</em>}</span>
                  <button type="button" className="icon-btn" aria-label={`Move ${m.title} up`} disabled={i === 0}
                    onClick={() => { const a = [...d.picked]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set({ picked: a }); }}><Icon name="up" size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Move ${m.title} down`} disabled={i === d.picked.length - 1}
                    onClick={() => { const a = [...d.picked]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; set({ picked: a }); }}><Icon name="down" size={15} /></button>
                  <button type="button" className="icon-btn" aria-label={`Remove ${m.title}`}
                    onClick={() => set({ picked: d.picked.filter((x) => x.id !== m.id) })}><Icon name="x" size={15} /></button>
                </li>
              ))}
              {d.picked.length === 0 && <li className="hint small">No mods yet. Add them below.</li>}
            </ol>
            <span className="input-icon">
              <Icon name="search" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a mod to add" aria-label="Find a mod to add" />
            </span>
            <ul className="vault-results short" role="list">
              {candidates.map((p) => (
                <li key={p.id}>
                  {p.icon ? <img src={p.icon} alt="" width="40" height="40" /> : <span className="thumb-blank">{p.title.slice(0, 1)}</span>}
                  <div className="vault-result-text">
                    <strong>{p.title}</strong>
                    <span>by {p.ownerName}{p.status !== 'published' ? ', draft' : ''}</span>
                  </div>
                  <button type="button" className="btn btn-small" onClick={() => set({ picked: [...d.picked, { id: p.id, title: p.title, icon: p.icon, status: p.status }] })}>Add</button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <label className="check">
          <input type="checkbox" checked={d.onHome} onChange={(e) => set({ onHome: e.target.checked })} />
          <span>Show as a row on the home page</span>
        </label>
        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button className="btn btn-primary" disabled={busy}>{d.id ? 'Save section' : 'Add section'}</button>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Modal>
  );
}
