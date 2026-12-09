import { useEffect, useRef, useState } from 'react';
import { api, type VaultMod } from '../api';
import { formatDate, Icon } from '../lib';

type Result = { mods: VaultMod[]; more: boolean; hiddenCount: number };

/** Search the FAF vault and pick a mod. Mods that already have a page are left out by the server. */
export function VaultPicker({ onPick, pickLabel = 'Use this mod' }: {
  onPick: (mod: VaultMod) => void;
  pickLabel?: string;
}) {
  const [q, setQ] = useState('');
  const [mods, setMods] = useState<VaultMod[] | null>(null);
  const [more, setMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const fetchPage = async (term: string, n: number) =>
    api.get<Result>(`/vault/search?q=${encodeURIComponent(term)}&page=${n}`);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setMods(null); setMore(false); setError(''); return; }
    const mine = ++seq.current;
    const t = setTimeout(async () => {
      setBusy(true);
      try {
        const res = await fetchPage(term, 1);
        if (mine === seq.current) {
          setMods(res.mods); setMore(res.more); setPage(1); setHiddenCount(res.hiddenCount); setError('');
        }
      } catch (e: any) {
        if (mine === seq.current) { setError(e.message); setMods(null); setMore(false); }
      } finally {
        if (mine === seq.current) setBusy(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [q]);

  const loadMore = async () => {
    const mine = seq.current;
    setBusy(true);
    try {
      const res = await fetchPage(q.trim(), page + 1);
      if (mine !== seq.current) return;
      setMods((m) => {
        const seen = new Set((m || []).map((x) => x.id));
        return [...(m || []), ...res.mods.filter((x) => !seen.has(x.id))];
      });
      setMore(res.more);
      setPage((p) => p + 1);
    } catch (e: any) {
      if (mine === seq.current) setError(e.message);
    } finally {
      if (mine === seq.current) setBusy(false);
    }
  };

  return (
    <div className="vault-picker">
      <label className="field">
        <span>Search the FAF vault</span>
        <span className="input-icon">
          <Icon name="search" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mod name, or an author like Deli" autoFocus />
        </span>
      </label>
      {hiddenCount > 0 && <p className="hint small">Mods that already have a page here are left out.</p>}
      {busy && !mods && <p className="hint">Searching…</p>}
      {error && <p className="error">{error}</p>}
      {mods && !mods.length && !busy && (
        <p className="hint">No vault mod matches "{q.trim()}"{hiddenCount > 0 ? ' that doesn\'t have a page yet' : ''}.</p>
      )}
      {mods && mods.length > 0 && (
        <ul className="vault-results" role="list">
          {mods.map((m) => (
            <li key={m.id}>
              {m.thumbnail ? <img src={m.thumbnail} alt="" width="48" height="48" /> : <span className="thumb-blank" />}
              <div className="vault-result-text">
                <strong>{m.name}</strong>
                <span>
                  {m.type === 'SIM' ? 'Sim mod' : m.type === 'UI' ? 'UI mod' : 'Mod'}, version {m.version ?? '?'}, by {m.author || m.uploader}
                  {m.updated ? `, ${formatDate(m.updated)}` : ''}
                </span>
              </div>
              <button type="button" className="btn btn-small" onClick={() => onPick(m)}>{pickLabel}</button>
            </li>
          ))}
          {more && (
            <li className="vault-more">
              <button type="button" className="btn btn-small" disabled={busy} onClick={loadMore}>
                {busy ? 'Loading…' : 'Show more'}
              </button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
