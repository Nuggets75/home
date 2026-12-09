// FAF vault data for mod pages: version, type, icon, update date, download.
//
// FAF's API needs a token for every /data read, so this goes through the FAF
// web client's public proxy, which attaches its own service login and caches
// each answer for a minute: https://webclient.faforever.com/api/faf/<resource>.
// Set VAULT_API to point somewhere else.
//
// Vault data is a bonus. When it can't be fetched, pages keep the last copy
// they had, and nothing else breaks.

import { db, now } from './db.js';

const VAULT_API = (process.env.VAULT_API || 'https://webclient.faforever.com/api/faf').replace(/\/$/, '');
const REFRESH_MINUTES = Number(process.env.VAULT_REFRESH_MINUTES || 30);
const TIMEOUT_MS = 12_000;
const INCLUDE = 'latestVersion,uploader';

let lastError = null;
export const vaultStatus = () => ({ api: VAULT_API, lastError });

async function getJson(pathAndQuery) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${VAULT_API}/${pathAndQuery}`, {
      signal: ctrl.signal,
      headers: { Accept: 'application/vnd.api+json, application/json', 'User-Agent': 'dp-home (vault sync)' }
    });
    if (!res.ok) throw new Error(`vault answered ${res.status}`);
    const json = await res.json();
    lastError = null;
    return json;
  } catch (err) {
    lastError = { message: err.name === 'AbortError' ? 'vault timed out' : err.message, at: now() };
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** RSQL string literal content: drop characters that would end or widen the pattern. */
const rsqlSafe = (s) => String(s).replace(/["'\\*()=;,]/g, ' ').trim();

function normalize(doc) {
  const included = new Map();
  for (const inc of doc.included || []) included.set(`${inc.type}:${inc.id}`, inc);
  const related = (item, rel) => {
    const ref = item.relationships?.[rel]?.data;
    return ref ? included.get(`${ref.type}:${ref.id}`) : null;
  };
  const items = Array.isArray(doc.data) ? doc.data : doc.data ? [doc.data] : [];
  return items.map((item) => {
    const a = item.attributes || {};
    const v = related(item, 'latestVersion')?.attributes || {};
    const uploader = related(item, 'uploader')?.attributes?.login || '';
    return {
      id: Number(item.id),
      name: a.displayName || '',
      author: a.author || uploader,
      uploader,
      version: v.version ?? null,
      type: v.type || '',
      uid: v.uid || '',
      description: v.description || '',
      download: v.downloadUrl || '',
      thumbnail: v.thumbnailUrl || '',
      repository: a.repositoryUrl || '',
      updated: v.updateTime || v.createTime || a.updateTime || null,
      hidden: Boolean(v.hidden),
      ranked: Boolean(v.ranked)
    };
  });
}

const SEARCH_PAGE = 50;

/**
 * Search the vault by mod name, author or uploader, newest first.
 * `exclude`: vault mod ids to leave out (mods that already have a page).
 * Returns one page of results and whether there are more.
 */
export async function searchVault(term, { exclude = [], page = 1 } = {}) {
  const t = rsqlSafe(term);
  if (t.length < 2) return { mods: [], more: false };
  const words = t.split(/\s+/).filter(Boolean).slice(0, 6);
  const nameClauses = words.map((w) => `displayName=="*${w}*"`).join(';');
  let filter = `latestVersion.hidden=="false";((${nameClauses}),author=="*${t}*",uploader.login=="*${t}*")`;
  const ids = [...new Set(exclude.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (ids.length) filter += `;id=out=(${ids.join(',')})`;
  const q = new URLSearchParams({
    filter,
    include: INCLUDE,
    sort: '-latestVersion.updateTime',
    'page[size]': String(SEARCH_PAGE),
    'page[number]': String(Math.max(1, Math.floor(page) || 1))
  });
  const mods = normalize(await getJson(`mod?${q}`));
  return { mods, more: mods.length === SEARCH_PAGE };
}

export async function fetchVaultMods(ids) {
  const clean = [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!clean.length) return [];
  const q = new URLSearchParams({
    filter: `id=in=(${clean.join(',')})`,
    include: INCLUDE,
    'page[size]': String(Math.min(100, clean.length))
  });
  return normalize(await getJson(`mod?${q}`));
}

const store = db.prepare('UPDATE pages SET vault_json = ?, vault_checked_at = ? WHERE vault_mod_id = ?');

/** Refresh vault data for the given pages (or every linked page). Returns how many were updated. */
export async function refreshVault(pageIds = null) {
  const rows = pageIds
    ? db.prepare(`SELECT DISTINCT vault_mod_id FROM pages WHERE vault_mod_id IS NOT NULL AND id IN (${pageIds.map(() => '?').join(',')})`).all(...pageIds)
    : db.prepare('SELECT DISTINCT vault_mod_id FROM pages WHERE vault_mod_id IS NOT NULL').all();
  const ids = rows.map((r) => r.vault_mod_id);
  let updated = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const mods = await fetchVaultMods(batch);
    const t = now();
    db.transaction(() => {
      for (const m of mods) {
        store.run(JSON.stringify(m), t, m.id);
        updated++;
      }
    })();
  }
  return updated;
}

export function startVaultRefresh() {
  const run = () => refreshVault().catch((err) => console.warn(`[vault] refresh failed: ${err.message}`));
  setTimeout(run, 5_000);
  setInterval(run, REFRESH_MINUTES * 60_000).unref();
}
