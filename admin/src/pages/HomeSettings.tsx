import { useEffect, useRef, useState } from 'react';
import { api, uploadFile } from '../api';
import { Icon, setNavigationBlocker, useToast } from '../lib';

type Tile = {
  id: number | null;
  key: string;
  title: string;
  url: string;
  description: string;
  note: string;
  icon: string;
  minor: boolean;
  hidden: boolean;
};
type IconDef = { key: string; label: string; svg: string };

let keySeq = 0;
const newKey = () => `t${++keySeq}`;

export function HomeSettings() {
  const toast = useToast();
  const [tagline, setTagline] = useState('');
  const [tiles, setTiles] = useState<Tile[] | null>(null);
  const [icons, setIcons] = useState<IconDef[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    api.get<{ tagline: string; links: any[]; icons: IconDef[] }>('/home').then((r) => {
      setTagline(r.tagline);
      setIcons(r.icons);
      setTiles(r.links.map((l) => ({ ...l, key: newKey() })));
    }).catch((e) => toast.show(e.message, 'error'));
  }, [toast]);

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  useEffect(() => {
    setNavigationBlocker(() => !dirtyRef.current || window.confirm('You have unsaved changes. Leave without saving?'));
    return () => setNavigationBlocker(null);
  }, []);

  const update = (key: string, patch: Partial<Tile>) => {
    setTiles((ts) => ts!.map((t) => (t.key === key ? { ...t, ...patch } : t)));
    setDirty(true);
  };
  const move = (i: number, d: number) => {
    setTiles((ts) => {
      const a = [...ts!];
      [a[i], a[i + d]] = [a[i + d], a[i]];
      return a;
    });
    setDirty(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/home', { tagline, links: tiles });
      const r = await api.get<{ tagline: string; links: any[] }>('/home');
      setTiles(r.links.map((l) => ({ ...l, key: newKey() })));
      setDirty(false);
      toast.show('Home page saved');
    } catch (e: any) {
      toast.show(e.message, 'error');
    } finally {
      setSaving(false);
    }
  };

  if (!tiles) return null;

  return (
    <div className="narrow wider">
      <div className="page-head">
        <h1>Home page</h1>
        <a className="btn" href="/" target="_blank" rel="noopener">View it <Icon name="external" size={15} /></a>
        <button type="button" className="btn btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
      </div>

      <label className="field">
        <span>Line under "Doodlepros"</span>
        <input value={tagline} maxLength={200} onChange={(e) => { setTagline(e.target.value); setDirty(true); }} />
      </label>

      <h2 className="sub-head">Tool tiles</h2>
      <p className="hint">Links to the DP websites, in this order. Smaller tiles go into the "For mod makers" row.</p>

      <ol className="tiles-edit" role="list">
        {tiles.map((t, i) => (
          <li key={t.key} className={t.hidden ? 'is-hidden' : ''}>
            <div className="tile-side">
              <IconChooser value={t.icon} icons={icons} onChange={(icon) => update(t.key, { icon })} />
              <button type="button" className="icon-btn" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={15} /></button>
              <button type="button" className="icon-btn" aria-label="Move down" disabled={i === tiles.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={15} /></button>
            </div>
            <div className="tile-fields">
              <div className="two">
                <label className="field"><span>Name</span><input value={t.title} maxLength={60} onChange={(e) => update(t.key, { title: e.target.value })} /></label>
                <label className="field"><span>Address</span><input value={t.url} maxLength={300} placeholder="https://" onChange={(e) => update(t.key, { url: e.target.value })} /></label>
              </div>
              <label className="field"><span>Description</span><input value={t.description} maxLength={200} onChange={(e) => update(t.key, { description: e.target.value })} /></label>
              <div className="two">
                <label className="field"><span>Note (optional)</span><input value={t.note} maxLength={40} placeholder="e.g. Now hosted by FAForever" onChange={(e) => update(t.key, { note: e.target.value })} /></label>
                <div className="checks">
                  <label className="check"><input type="checkbox" checked={t.minor} onChange={(e) => update(t.key, { minor: e.target.checked })} /><span>Smaller tile, for mod makers</span></label>
                  <label className="check"><input type="checkbox" checked={t.hidden} onChange={(e) => update(t.key, { hidden: e.target.checked })} /><span>Hidden</span></label>
                </div>
              </div>
            </div>
            <button type="button" className="icon-btn tile-remove" aria-label={`Remove ${t.title || 'tile'}`}
              onClick={() => { setTiles((ts) => ts!.filter((x) => x.key !== t.key)); setDirty(true); }}><Icon name="trash" size={16} /></button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn" onClick={() => {
        setTiles((ts) => [...ts!, { id: null, key: newKey(), title: '', url: 'https://', description: '', note: '', icon: 'globe', minor: false, hidden: false }]);
        setDirty(true);
      }}><Icon name="plus" size={16} /> Add tile</button>

      <h2 className="sub-head">Vault data</h2>
      <p className="hint">Mod pages linked to the FAF vault update every 30 minutes by themselves. Use this after a release if you don't want to wait.</p>
      <button type="button" className="btn" disabled={refreshing} onClick={async () => {
        setRefreshing(true);
        try {
          const r = await api.post<{ updated: number }>('/vault/refresh-all');
          toast.show(`Updated ${r.updated} ${r.updated === 1 ? 'page' : 'pages'} from the vault`);
        } catch (e: any) { toast.show(e.message, 'error'); } finally { setRefreshing(false); }
      }}><Icon name="refresh" size={16} /> {refreshing ? 'Updating…' : 'Update all pages from the vault now'}</button>
    </div>
  );
}

function IconChooser({ value, icons, onChange }: { value: string; icons: IconDef[]; onChange: (v: string) => void }) {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const current = icons.find((i) => i.key === value);
  return (
    <details className="icon-chooser">
      <summary className="tile-icon" aria-label="Change icon" title="Change icon">
        {value.startsWith('/uploads/') ? <img src={value} alt="" /> : <span dangerouslySetInnerHTML={{ __html: (current || icons.find((i) => i.key === 'globe'))?.svg || '' }} />}
      </summary>
      <div className="icon-menu">
        {icons.map((i) => (
          <button key={i.key} type="button" title={i.label} aria-label={i.label} className={i.key === value ? 'on' : ''}
            onClick={(e) => { onChange(i.key); (e.currentTarget.closest('details') as HTMLDetailsElement).open = false; }}
            dangerouslySetInnerHTML={{ __html: i.svg }} />
        ))}
        <button type="button" className="icon-upload" onClick={() => input.current?.click()}>Upload…</button>
        <input ref={input} type="file" accept="image/png,image/webp,image/gif,image/jpeg" hidden onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (!f) return;
          try {
            const up = await uploadFile(f);
            onChange(up.url);
          } catch (err: any) { toast.show(err.message, 'error'); }
        }} />
      </div>
    </details>
  );
}
