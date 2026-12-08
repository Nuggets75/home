import { useEffect, useRef, useState } from 'react';
import { api, type VaultMod } from '../api';
import { formatDate, Icon } from '../lib';

/** Search the FAF vault and pick a mod. */
export function VaultPicker({ onPick, pickLabel = 'Use this mod', currentPageSlug }: {
  onPick: (mod: VaultMod) => void;
  pickLabel?: string;
  currentPageSlug?: string;
}) {
  const [q, setQ] = useState('');
  const [mods, setMods] = useState<VaultMod[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setMods(null); setError(''); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const res = await api.get<{ mods: VaultMod[] }>(`/vault/search?q=${encodeURIComponent(term)}`);
        if (mine === seq.current) { setMods(res.mods); setError(''); }
      } catch (e: any) {
        if (mine === seq.current) { setError(e.message); setMods(null); }
      } finally {
        if (mine === seq.current) setBusy(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <div className="vault-picker">
      <label className="field">
        <span>Search the FAF vault</span>
        <span className="input-icon">
          <Icon name="search" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mod name, or an author like Deli" autoFocus />
        </span>
      </label>
      {busy && <p className="hint">Searching…</p>}
      {error && <p className="error">{error}</p>}
      {mods && !mods.length && !busy && <p className="hint">No vault mod matches "{q.trim()}".</p>}
      {mods && mods.length > 0 && (
        <ul className="vault-results" role="list">
          {mods.map((m) => {
            const usedElsewhere = m.usedBy && m.usedBy.slug !== currentPageSlug;
            return (
              <li key={m.id}>
                {m.thumbnail ? <img src={m.thumbnail} alt="" width="48" height="48" /> : <span className="thumb-blank" />}
                <div className="vault-result-text">
                  <strong>{m.name}</strong>
                  <span>
                    {m.type === 'SIM' ? 'Sim mod' : m.type === 'UI' ? 'UI mod' : 'Mod'}, version {m.version ?? '?'}, by {m.author || m.uploader}
                    {m.updated ? `, ${formatDate(m.updated)}` : ''}
                  </span>
                  {usedElsewhere && <span className="warn">Already shown on the page "{m.usedBy!.title}"</span>}
                </div>
                <button type="button" className="btn btn-small" onClick={() => onPick(m)}>{pickLabel}</button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
