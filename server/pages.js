// Mod pages and sections: queries plus the shape both the public site and the
// admin panel work with.

import { db } from './db.js';

export const RESERVED_SLUGS = new Set([
  'admin', 'api', 'uploads', 'assets', 'static', 'css', 'js', 'fonts', 'img', 'images',
  'mods', 'tools', 'login', 'logout', 'setup', 'invite', 'reset', 'healthz', 'health',
  'favicon.ico', 'robots.txt', 'sitemap.xml', 'logo.svg', 'feed', 'rss', 'search',
  'about', 'new', 'edit', 'preview', 'home', 'index', 'www'
]);

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(text) {
  return String(text || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Why a slug can't be used for page `pageId`, or null when it can. */
export function slugProblem(slug, pageId = null) {
  if (!slug || slug.length < 2) return 'The address needs at least 2 characters.';
  if (slug.length > 80) return 'The address can have at most 80 characters.';
  if (!SLUG_RE.test(slug)) return 'Use lowercase letters, digits and single dashes.';
  if (RESERVED_SLUGS.has(slug)) return `"${slug}" is used by the site itself.`;
  const page = db.prepare('SELECT id, title FROM pages WHERE slug = ?').get(slug);
  if (page && page.id !== pageId) return `"${page.title}" already uses this address.`;
  const old = db.prepare(
    'SELECT p.id, p.title FROM slug_history h JOIN pages p ON p.id = h.page_id WHERE h.slug = ?'
  ).get(slug);
  if (old && old.id !== pageId) return `"${old.title}" used this address before, and old links still lead there.`;
  return null;
}

export function freeSlug(base, pageId = null) {
  let slug = slugify(base) || 'mod';
  if (slug.length < 2) slug = `${slug}-mod`;
  if (!slugProblem(slug, pageId)) return slug;
  for (let i = 2; i < 500; i++) {
    const s = `${slug.slice(0, 75)}-${i}`;
    if (!slugProblem(s, pageId)) return s;
  }
  return `${slug.slice(0, 60)}-${Date.now().toString(36)}`;
}

const SELECT = `
  SELECT p.*, u.display_name AS owner_name, u.username AS owner_username
  FROM pages p LEFT JOIN users u ON u.id = p.owner_id`;

function parseVault(json) {
  if (!json) return null;
  try { return JSON.parse(json); } catch { return null; }
}

/** The page as everything outside the database sees it. */
export function view(row) {
  if (!row) return null;
  const vault = parseVault(row.vault_json);
  const typeRaw = (vault?.type || row.mod_type || '').toUpperCase();
  const vaultUpdated = vault?.updated ? Date.parse(vault.updated) : null;
  const version = vault && vault.version != null ? String(vault.version) : row.version_label || '';
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    summary: row.summary,
    tags: row.tags ? row.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    credits: row.credits,
    status: row.status,
    ownerId: row.owner_id,
    ownerName: row.owner_name || 'DP',
    ownerUsername: row.owner_username || '',
    icon: row.icon || vault?.thumbnail || '',
    ownIcon: row.icon || '',
    modType: typeRaw === 'SIM' ? 'Sim' : typeRaw === 'UI' ? 'UI' : '',
    version,
    versionLabel: row.version_label,
    modTypeSetting: row.mod_type,
    vault,
    vaultModId: row.vault_mod_id,
    vaultCheckedAt: row.vault_checked_at,
    // "Updated" for visitors: the newer of the vault release and the page edit
    updated: Math.max(row.updated_at, Number.isFinite(vaultUpdated) ? vaultUpdated : 0),
    releasedAt: Number.isFinite(vaultUpdated) ? vaultUpdated : null,
    createdAt: row.created_at,
    editedAt: row.updated_at,
    publishedAt: row.published_at,
    bodyHtml: row.body_html,
    bodyJson: row.body_json
  };
}

export function getPage(id) {
  return view(db.prepare(`${SELECT} WHERE p.id = ?`).get(id));
}

export function getPageBySlug(slug) {
  return view(db.prepare(`${SELECT} WHERE p.slug = ?`).get(slug));
}

/** Old address of a renamed page, or null. */
export function redirectFor(slug) {
  const row = db.prepare(
    'SELECT p.slug FROM slug_history h JOIN pages p ON p.id = h.page_id WHERE h.slug = ?'
  ).get(slug);
  return row ? row.slug : null;
}

export function listPublished() {
  return db.prepare(`${SELECT} WHERE p.status = 'published'`).all().map(view)
    .sort((a, b) => b.updated - a.updated);
}

export function listAll() {
  return db.prepare(SELECT).all().map(view).sort((a, b) => b.editedAt - a.editedAt);
}

// ---------- sections ----------

export const SECTION_SELECT = 'SELECT * FROM sections';

export function sectionView(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    description: row.description,
    mode: row.mode,
    ownerId: row.owner_id,
    modType: row.mod_type,
    onHome: Boolean(row.on_home),
    position: row.position,
    createdBy: row.created_by ?? null
  };
}

export function listSections() {
  return db.prepare(`${SECTION_SELECT} ORDER BY position, id`).all().map(sectionView);
}

export function getSectionBySlug(slug) {
  return sectionView(db.prepare(`${SECTION_SELECT} WHERE slug = ?`).get(slug));
}

/** Does an automatic section's rule match this page? */
export function autoMatches(section, page) {
  if (section.mode !== 'auto') return false;
  if (!section.ownerId && !section.modType) return false;
  if (section.ownerId && page.ownerId !== section.ownerId) return false;
  if (section.modType && (page.modType || '').toUpperCase() !== section.modType) return false;
  return true;
}

/**
 * The mods in a section. Automatic: every match, newest first.
 * Hand-picked: in the order they were picked.
 * `pages` is the pool to pick from (normally the published pages).
 */
export function sectionMembers(section, pages) {
  if (section.mode === 'auto') return pages.filter((p) => autoMatches(section, p));
  const order = db.prepare('SELECT page_id, position FROM section_items WHERE section_id = ? ORDER BY position')
    .all(section.id);
  const byId = new Map(pages.map((p) => [p.id, p]));
  return order.map((o) => byId.get(o.page_id)).filter(Boolean);
}

/** Sections a page shows up in. */
export function sectionsOf(page, sections = listSections()) {
  const picked = new Set(
    db.prepare('SELECT section_id FROM section_items WHERE page_id = ?').all(page.id).map((r) => r.section_id)
  );
  return sections.filter((s) => (s.mode === 'picked' ? picked.has(s.id) : autoMatches(s, page)));
}
