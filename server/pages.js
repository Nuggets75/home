// Mod and group pages: queries plus the shape both the public site and the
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
    kind: row.kind,
    summary: row.summary,
    tags: row.tags ? row.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    credits: row.credits,
    status: row.status,
    featured: Boolean(row.featured),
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

export function groupMembers(groupId, publishedOnly = true) {
  return db.prepare(
    `${SELECT} JOIN group_items g ON g.page_id = p.id
     WHERE g.group_id = ? ${publishedOnly ? "AND p.status = 'published'" : ''}
     ORDER BY g.position, p.title`
  ).all(groupId).map(view);
}

export function groupsOf(pageId) {
  return db.prepare(
    `${SELECT} JOIN group_items g ON g.group_id = p.id
     WHERE g.page_id = ? AND p.status = 'published' ORDER BY p.title`
  ).all(pageId).map(view);
}
