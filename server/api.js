// JSON API for the admin panel. Everything under /api.
//
// Roles: editors can do everything (every page, sections, the home page)
// except accounts; only admins manage accounts and invites.

import express from 'express';
import { db, now, getSetting, setSetting } from './db.js';
import {
  login, createSession, destroySession, dropSessions, publicUser,
  hashPassword, verifyPassword, checkPasswordRules, checkUsername,
  createToken, findToken, useToken,
  loginBlocked, loginFailed, loginSucceeded
} from './auth.js';
import { cleanBody } from './sanitize.js';
import {
  getPage, listAll, listPublished, slugProblem, freeSlug, slugify, SLUG_RE,
  listSections, sectionMembers, autoMatches
} from './pages.js';
import { receive, storeUpload, uploadLimits } from './uploads.js';
import { searchVault, refreshVault, vaultStatus, fetchVaultMods } from './vault.js';
import { iconKeys } from './icons.js';
import {
  receiveFile, storePageFile, listFiles, usedBy, deleteFile, pageFileRows, removeFromDisk,
  PAGE_LIMIT, FileError, mb, limitText
} from './files.js';

export const api = express.Router();

api.use(express.json({ limit: '4mb' }));

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// Requests that change something must come from our own pages: they carry a
// custom header (a cross-site form or image can't add one), and the Origin,
// when the browser sends it, must be this site.
api.use((req, _res, next) => {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  if (req.get('x-dp') !== '1') return next(new HttpError(403, 'Missing request header.'));
  const origin = req.get('origin');
  if (origin) {
    let host = null;
    try { host = new URL(origin).host; } catch { /* bad origin */ }
    if (host !== req.get('host')) return next(new HttpError(403, 'Request from another site.'));
  }
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Log in first.'));
  next();
}
function requireAdmin(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Log in first.'));
  if (req.user.role !== 'admin') return next(new HttpError(403, 'Only admins can do this.'));
  next();
}

const str = (v, max, label) => {
  if (v == null) return '';
  if (typeof v !== 'string') fail(400, `${label} must be text.`);
  const s = v.trim();
  if (s.length > max) fail(400, `${label} can have at most ${max} characters.`);
  return s;
};

const linkFor = (req, path) => `${req.app.locals.publicUrl(req)}${path}`;

// ---------- session ----------

api.get('/session', (req, res) => {
  const needsSetup = db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0;
  res.json({ user: publicUser(req.user), needsSetup, limits: uploadLimits });
});

api.post('/login', (req, res) => {
  const ip = req.ip;
  if (loginBlocked(ip)) fail(429, 'Too many failed logins. Wait 15 minutes and try again.');
  const row = login(req.body?.username, req.body?.password);
  if (!row) {
    loginFailed(ip);
    fail(401, 'Wrong username or password.');
  }
  loginSucceeded(ip);
  createSession(res, req, row.id);
  res.json({ user: publicUser(row) });
});

api.post('/logout', (req, res) => {
  destroySession(req, res);
  res.json({ ok: true });
});

// ---------- one-time links ----------

api.get('/links/:purpose/:token', (req, res) => {
  const { purpose, token } = req.params;
  if (!['setup', 'invite', 'reset'].includes(purpose)) fail(404, 'Unknown link.');
  const row = findToken(token, purpose);
  if (!row) return res.json({ valid: false });
  const out = { valid: true, role: row.role };
  if (purpose === 'reset') {
    const u = db.prepare('SELECT username, display_name FROM users WHERE id = ?').get(row.user_id);
    if (!u) return res.json({ valid: false });
    out.username = u.username;
  }
  res.json(out);
});

function newAccount(req, res, purpose) {
  const { token, username, displayName, password } = req.body || {};
  const row = findToken(token, purpose);
  if (!row) fail(410, 'This link has expired or was already used. Ask for a new one.');
  if (purpose === 'setup' && db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) {
    fail(410, 'The admin account already exists.');
  }
  const uErr = checkUsername(username);
  if (uErr) fail(400, uErr);
  const pErr = checkPasswordRules(password);
  if (pErr) fail(400, pErr);
  const name = str(displayName, 40, 'Display name') || username;
  if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) fail(409, 'This username is taken.');
  const role = purpose === 'setup' ? 'admin' : row.role === 'admin' ? 'admin' : 'editor';
  const info = db.prepare(
    'INSERT INTO users (username, display_name, pass_hash, role, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(username, name, hashPassword(password), role, now());
  useToken(token, info.lastInsertRowid);
  createSession(res, req, info.lastInsertRowid);
  res.json({ user: { id: info.lastInsertRowid, username, displayName: name, role } });
}

api.post('/setup', (req, res) => newAccount(req, res, 'setup'));
api.post('/invite/accept', (req, res) => newAccount(req, res, 'invite'));

api.post('/reset', (req, res) => {
  const { token, password } = req.body || {};
  const row = findToken(token, 'reset');
  if (!row) fail(410, 'This link has expired or was already used. Ask an admin for a new one.');
  const pErr = checkPasswordRules(password);
  if (pErr) fail(400, pErr);
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), row.user_id);
  useToken(token, row.user_id);
  dropSessions(row.user_id);
  createSession(res, req, row.user_id);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
  res.json({ user: publicUser(u) });
});

// ---------- own account ----------

api.patch('/me', requireUser, (req, res) => {
  const name = str(req.body?.displayName, 40, 'Display name');
  if (!name) fail(400, 'Enter a display name.');
  db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run(name, req.user.id);
  res.json({ user: { ...publicUser(req.user), displayName: name } });
});

api.post('/me/password', requireUser, (req, res) => {
  const { current, next } = req.body || {};
  const u = db.prepare('SELECT pass_hash FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(String(current || ''), u.pass_hash)) fail(400, 'Your current password is wrong.');
  const pErr = checkPasswordRules(next);
  if (pErr) fail(400, pErr);
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(next), req.user.id);
  dropSessions(req.user.id, req);
  res.json({ ok: true });
});

// ---------- pages ----------


function adminPageShape(p, user) {
  return {
    id: p.id, slug: p.slug, title: p.title, status: p.status,
    summary: p.summary, icon: p.icon, ownIcon: p.ownIcon, modType: p.modType, version: p.version,
    ownerId: p.ownerId, ownerName: p.ownerName,
    editedAt: p.editedAt, updated: p.updated, vaultModId: p.vaultModId,
    canEdit: true
  };
}

api.get('/pages', requireUser, (req, res) => {
  const pages = listAll()
    .map((p) => adminPageShape(p, req.user));
  res.json({ pages });
});

function fullPage(p, user) {
  return {
    ...adminPageShape(p, user),
    tags: p.tags.join(', '),
    credits: p.credits,
    versionLabel: p.versionLabel,
    modTypeSetting: p.modTypeSetting,
    vault: p.vault,
    vaultCheckedAt: p.vaultCheckedAt,
    bodyJson: p.bodyJson ? JSON.parse(p.bodyJson) : null,
    bodyHtml: p.bodyHtml,
    sections: pageSections(p),
    files: listFiles(p.id),
    filesUsed: usedBy(p.id),
    filesLimit: PAGE_LIMIT,
    createdAt: p.createdAt,
    publishedAt: p.publishedAt
  };
}

function loadEditable(req) {
  const id = Number(req.params.id);
  const page = Number.isInteger(id) ? getPage(id) : null;
  if (!page) fail(404, 'This page does not exist.');
  return page;
}

api.get('/pages/:id', requireUser, (req, res) => {
  res.json({ page: fullPage(loadEditable(req), req.user) });
});

api.post('/pages', requireUser, wrap(async (req, res) => {
  const b = req.body || {};
  let title = str(b.title, 120, 'Title');
  let summary = '';
  let modType = '';
  let vaultId = null;
  let vaultJson = null;
  let bodyHtml = '';
  if (b.vaultModId) {
    vaultId = Number(b.vaultModId);
    const [mod] = await fetchVaultMods([vaultId]).catch(() => []);
    if (mod) {
      title = title || mod.name;
      modType = mod.type || '';
      vaultJson = JSON.stringify(mod);
      // The vault description's first paragraph becomes the short description,
      // the rest starts the page text, so nothing shows twice.
      const paras = mod.description.replace(/\r/g, '').trim().split(/\n{2,}/).map((x) => x.trim()).filter(Boolean);
      if (paras.length) {
        const first = paras[0].replace(/\s+/g, ' ');
        if (first.length <= 300) {
          summary = first;
          paras.shift();
        }
        bodyHtml = cleanBody(paras.map((para) => `<p>${escHtml(para).replace(/\n/g, '<br>')}</p>`).join(''));
      }
    }
  }
  if (!title) fail(400, 'Enter a title.');
  const slug = b.slug ? String(b.slug) : freeSlug(title);
  const problem = slugProblem(slug);
  if (problem) fail(400, problem);
  const t = now();
  const info = db.prepare(
    `INSERT INTO pages (slug, title, summary, body_html, mod_type, vault_mod_id, vault_json, vault_checked_at,
                        owner_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(slug, title, summary, bodyHtml, modType, vaultId, vaultJson, vaultJson ? t : null, req.user.id, t, t);
  res.status(201).json({ page: fullPage(getPage(info.lastInsertRowid), req.user) });
}));

function escHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

api.put('/pages/:id', requireUser, wrap(async (req, res) => {
  const page = loadEditable(req);
  const b = req.body || {};
  const title = str(b.title, 120, 'Title');
  if (!title) fail(400, 'Enter a title.');
  const slug = String(b.slug ?? page.slug).trim();
  const problem = slugProblem(slug, page.id);
  if (problem) fail(400, problem);

  const status = b.status === 'published' ? 'published' : 'draft';
  const summary = str(b.summary, 300, 'Short description');
  const credits = str(b.credits, 200, 'Credits');
  const versionLabel = str(b.versionLabel, 40, 'Version');
  const modType = ['UI', 'SIM'].includes(b.modTypeSetting) ? b.modTypeSetting : '';
  const tags = str(b.tags, 200, 'Tags').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 12).join(', ');

  let icon = b.ownIcon ? String(b.ownIcon) : null;
  if (icon && !/^\/uploads\/[A-Za-z0-9._-]+$/.test(icon)) fail(400, 'The icon must be an uploaded image.');

  const bodyHtml = cleanBody(b.bodyHtml);
  let bodyJson = null;
  if (b.bodyJson != null) {
    bodyJson = JSON.stringify(b.bodyJson);
    if (bodyJson.length > 3_000_000) fail(413, 'This page is too long to save.');
  }

  let vaultId = b.vaultModId == null || b.vaultModId === '' ? null : Number(b.vaultModId);
  if (vaultId != null && !(Number.isInteger(vaultId) && vaultId > 0)) fail(400, 'Invalid vault mod.');
  const vaultChanged = vaultId !== (page.vaultModId ?? null);

  let ownerId = page.ownerId;
  if (b.ownerId != null && Number(b.ownerId) !== page.ownerId) {
    const u = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(b.ownerId));
    if (!u) fail(400, 'That account does not exist.');
    ownerId = u.id;
  }

  // Hand-picked sections this page should be in (automatic ones decide by themselves).
  let pickedSections = null;
  if (Array.isArray(b.sections)) {
    const valid = new Set(db.prepare("SELECT id FROM sections WHERE mode = 'picked'").all().map((r) => r.id));
    pickedSections = new Set(b.sections.map(Number).filter((id) => valid.has(id)));
  }

  const t = now();
  db.transaction(() => {
    if (slug !== page.slug) {
      db.prepare('DELETE FROM slug_history WHERE slug = ?').run(slug);
      db.prepare('INSERT OR REPLACE INTO slug_history (slug, page_id) VALUES (?, ?)').run(page.slug, page.id);
    }
    db.prepare(
      `UPDATE pages SET slug = ?, title = ?, status = ?, summary = ?, credits = ?, version_label = ?,
              mod_type = ?, tags = ?, icon = ?, body_html = ?, body_json = ?, vault_mod_id = ?,
              vault_json = CASE WHEN ? THEN NULL ELSE vault_json END,
              owner_id = ?, updated_at = ?,
              published_at = CASE WHEN ? = 'published' AND published_at IS NULL THEN ? ELSE published_at END
       WHERE id = ?`
    ).run(slug, title, status, summary, credits, versionLabel, modType, tags, icon, bodyHtml, bodyJson,
      vaultId, vaultChanged ? 1 : 0, ownerId, t, status, t, page.id);
    if (pickedSections) {
      const current = new Set(db.prepare('SELECT section_id FROM section_items WHERE page_id = ?').all(page.id).map((r) => r.section_id));
      for (const id of current) {
        if (!pickedSections.has(id)) db.prepare('DELETE FROM section_items WHERE section_id = ? AND page_id = ?').run(id, page.id);
      }
      for (const id of pickedSections) {
        if (current.has(id)) continue;
        const next = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM section_items WHERE section_id = ?').get(id).n;
        db.prepare('INSERT INTO section_items (section_id, page_id, position) VALUES (?, ?, ?)').run(id, page.id, next);
      }
    }
  })();

  let vaultError = null;
  if (vaultId && vaultChanged) {
    await refreshVault([page.id]).catch((err) => { vaultError = err.message; });
  }
  res.json({ page: fullPage(getPage(page.id), req.user), vaultError });
}));

api.delete('/pages/:id', requireUser, wrap(async (req, res) => {
  const page = loadEditable(req);
  const files = pageFileRows(page.id);
  db.prepare('DELETE FROM pages WHERE id = ?').run(page.id);
  await removeFromDisk(files);
  res.json({ ok: true });
}));

// ---------- test-version files ----------

api.post('/pages/:id/files', requireUser, (req, res, next) => {
  const page = loadEditable(req);
  // Turn a too-big upload away before receiving it, when the size is known.
  const declared = Number(req.get('content-length') || 0);
  const used = usedBy(page.id);
  if (declared && used + declared > PAGE_LIMIT + 64 * 1024) {
    return next(new HttpError(413, `This page has ${mb(used)} of ${limitText()} used, and this file doesn't fit. Delete an older file first.`));
  }
  receiveFile(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `A page can hold at most ${limitText()} of test files.`));
      return next(new HttpError(400, 'The upload could not be read.'));
    }
    storePageFile(page.id, req.file, req.body?.note, req.user.id)
      .then((file) => res.status(201).json({ file, used: usedBy(page.id), limit: PAGE_LIMIT }))
      .catch((e) => next(e instanceof FileError ? new HttpError(e.status, e.message) : e));
  });
});

api.patch('/files/:id', requireUser, (req, res) => {
  const id = Number(req.params.id);
  if (!db.prepare('SELECT 1 FROM page_files WHERE id = ?').get(id)) fail(404, 'This file does not exist.');
  const note = str(req.body?.note, 200, 'Note');
  db.prepare('UPDATE page_files SET note = ? WHERE id = ?').run(note, id);
  res.json({ ok: true });
});

api.delete('/files/:id', requireUser, wrap(async (req, res) => {
  const row = await deleteFile(Number(req.params.id));
  if (!row) fail(404, 'This file does not exist.');
  res.json({ ok: true, used: usedBy(row.page_id), limit: PAGE_LIMIT });
}));

api.post('/pages/:id/vault-refresh', requireUser, wrap(async (req, res) => {
  const page = loadEditable(req);
  if (!page.vaultModId) fail(400, 'This page is not linked to a vault mod.');
  try {
    await refreshVault([page.id]);
  } catch (err) {
    fail(502, `The vault could not be reached: ${err.message}`);
  }
  res.json({ page: fullPage(getPage(page.id), req.user) });
}));

api.get('/slug-check', requireUser, (req, res) => {
  const slug = String(req.query.slug || '');
  const id = req.query.id ? Number(req.query.id) : null;
  const problem = slugProblem(slug, id);
  res.json({ ok: !problem, problem, suggestion: problem ? freeSlug(slugify(slug) || 'mod', id) : null });
});

// ---------- sections ----------

/** Every section, and whether this page is in it, for the page editor. */
function pageSections(p) {
  const picked = new Set(db.prepare('SELECT section_id FROM section_items WHERE page_id = ?').all(p.id).map((r) => r.section_id));
  return listSections().map((s) => ({
    id: s.id,
    title: s.title,
    mode: s.mode,
    rule: ruleText(s),
    inIt: s.mode === 'picked' ? picked.has(s.id) : autoMatches(s, p)
  }));
}

const userName = (id) => db.prepare('SELECT display_name FROM users WHERE id = ?').get(id)?.display_name || 'a removed account';

function ruleText(s) {
  if (s.mode === 'picked') return 'Hand-picked';
  const type = s.modType === 'UI' ? 'UI mods' : s.modType === 'SIM' ? 'Sim mods' : 'Mods';
  return s.ownerId ? `${type} made by ${userName(s.ownerId)}` : s.modType ? `All ${type.toLowerCase()}` : 'Nothing yet: pick a person or a type';
}

function loadSection(req) {
  const s = listSections().find((x) => x.id === Number(req.params.id));
  if (!s) fail(404, 'This section does not exist.');
  return s;
}

function sectionShape(s, published) {
  const members = sectionMembers(s, published);
  return {
    ...s,
    createdByName: s.createdBy ? userName(s.createdBy) : '',
    rule: ruleText(s),
    count: members.length,
    preview: members.slice(0, 6).map((m) => ({ id: m.id, title: m.title, icon: m.icon }))
  };
}

api.get('/sections', requireUser, (req, res) => {
  const published = listPublished();
  res.json({ sections: listSections().map((s) => sectionShape(s, published)) });
});

api.get('/sections/:id', requireUser, (req, res) => {
  const s = loadSection(req);
  const all = listAll();
  const picked = s.mode === 'picked' ? sectionMembers(s, all).map((m) => ({ id: m.id, title: m.title, icon: m.icon, status: m.status, ownerName: m.ownerName })) : [];
  res.json({ section: { ...sectionShape(s, listPublished()), picked } });
});

function readSection(b, id = null) {
  const title = str(b.title, 60, 'Name');
  if (!title) fail(400, 'Give the section a name.');
  const slug = String(b.slug || slugify(title)).trim();
  if (!SLUG_RE.test(slug) || slug.length < 2 || slug.length > 60) fail(400, 'Use lowercase letters, digits and single dashes for the address.');
  const taken = db.prepare('SELECT id, title FROM sections WHERE slug = ?').get(slug);
  if (taken && taken.id !== id) fail(400, `The section "${taken.title}" already uses /mods/${slug}.`);
  const mode = b.mode === 'picked' ? 'picked' : 'auto';
  let ownerId = null;
  if (mode === 'auto' && b.ownerId) {
    const u = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(b.ownerId));
    if (!u) fail(400, 'That account does not exist.');
    ownerId = u.id;
  }
  const modType = mode === 'auto' && ['UI', 'SIM'].includes(b.modType) ? b.modType : '';
  if (mode === 'auto' && !ownerId && !modType) fail(400, 'Pick who made the mods, a type, or both.');
  return {
    slug, title, mode, ownerId, modType,
    description: str(b.description, 200, 'Description'),
    onHome: b.onHome === false ? 0 : 1
  };
}

function savePicked(sectionId, ids) {
  if (!Array.isArray(ids)) return;
  const valid = new Set(db.prepare('SELECT id FROM pages').all().map((r) => r.id));
  const clean = [...new Set(ids.map(Number))].filter((id) => valid.has(id));
  db.prepare('DELETE FROM section_items WHERE section_id = ?').run(sectionId);
  const ins = db.prepare('INSERT INTO section_items (section_id, page_id, position) VALUES (?, ?, ?)');
  clean.forEach((id, i) => ins.run(sectionId, id, i));
}

api.post('/sections', requireUser, (req, res) => {
  const v = readSection(req.body || {});
  const t = now();
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS n FROM sections').get().n;
  const id = db.transaction(() => {
    const info = db.prepare(
      `INSERT INTO sections (slug, title, description, mode, owner_id, mod_type, on_home, position, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(v.slug, v.title, v.description, v.mode, v.ownerId, v.modType, v.onHome, pos, req.user.id, t, t);
    if (v.mode === 'picked') savePicked(info.lastInsertRowid, req.body?.picked);
    return info.lastInsertRowid;
  })();
  res.status(201).json({ id });
});

api.put('/sections/:id', requireUser, (req, res) => {
  const id = loadSection(req).id;
  const v = readSection(req.body || {}, id);
  db.transaction(() => {
    db.prepare(
      `UPDATE sections SET slug = ?, title = ?, description = ?, mode = ?, owner_id = ?, mod_type = ?, on_home = ?, updated_at = ?
       WHERE id = ?`
    ).run(v.slug, v.title, v.description, v.mode, v.ownerId, v.modType, v.onHome, now(), id);
    if (v.mode === 'picked') savePicked(id, req.body?.picked);
    else db.prepare('DELETE FROM section_items WHERE section_id = ?').run(id);
  })();
  res.json({ ok: true });
});

api.post('/sections/order', requireUser, (req, res) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number) : fail(400, 'Missing order.');
  const upd = db.prepare('UPDATE sections SET position = ? WHERE id = ?');
  db.transaction(() => ids.forEach((id, i) => upd.run(i, id)))();
  res.json({ ok: true });
});

api.patch('/sections/:id', requireUser, (req, res) => {
  const s = loadSection(req);
  if (typeof req.body?.onHome !== 'boolean') fail(400, 'Nothing to change.');
  db.prepare('UPDATE sections SET on_home = ? WHERE id = ?').run(req.body.onHome ? 1 : 0, s.id);
  res.json({ ok: true });
});

api.delete('/sections/:id', requireUser, (req, res) => {
  const s = loadSection(req);
  db.prepare('DELETE FROM sections WHERE id = ?').run(s.id);
  res.json({ ok: true });
});

// ---------- vault ----------

// Mods that already have a page are left out, so the results only show
// what's still missing on the site.
api.get('/vault/search', requireUser, wrap(async (req, res) => {
  const q = String(req.query.q || '').slice(0, 80);
  const page = Number(req.query.page) || 1;
  const linked = db.prepare('SELECT DISTINCT vault_mod_id AS v FROM pages WHERE vault_mod_id IS NOT NULL').all().map((r) => r.v);
  try {
    const { mods, more } = await searchVault(q, { exclude: linked, page });
    res.json({ mods, more, hiddenCount: linked.length });
  } catch (err) {
    fail(502, `The vault could not be reached: ${err.message}`);
  }
}));

api.post('/vault/refresh-all', requireUser, wrap(async (_req, res) => {
  try {
    const n = await refreshVault();
    res.json({ updated: n });
  } catch (err) {
    fail(502, `The vault could not be reached: ${err.message}`);
  }
}));

api.get('/vault/status', requireUser, (_req, res) => res.json(vaultStatus()));

// ---------- uploads ----------

api.post('/uploads', requireUser, (req, res, next) => {
  receive(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new HttpError(413, `Files can be at most ${Math.max(uploadLimits.imageMb, uploadLimits.videoMb)} MB.`));
      return next(new HttpError(400, 'The upload could not be read.'));
    }
    storeUpload(req.file, req.user.id)
      .then((up) => res.status(201).json({ upload: up }))
      .catch(next);
  });
});

api.get('/uploads', requireUser, (req, res) => {
  const mine = req.query.mine === '1';
  const rows = mine
    ? db.prepare("SELECT * FROM uploads WHERE owner_id = ? AND mime LIKE 'image/%' ORDER BY created_at DESC LIMIT 200").all(req.user.id)
    : db.prepare("SELECT * FROM uploads WHERE mime LIKE 'image/%' ORDER BY created_at DESC LIMIT 200").all();
  res.json({ uploads: rows.map((r) => ({ id: r.id, url: `/uploads/${r.file}`, width: r.width, height: r.height, original: r.original })) });
});

// ---------- home page tiles and text (admin) ----------

api.get('/home', requireUser, (_req, res) => {
  res.json({
    tagline: getSetting('tagline'),
    links: db.prepare('SELECT * FROM links ORDER BY position, id').all().map((l) => ({ ...l, minor: Boolean(l.minor), hidden: Boolean(l.hidden) })),
    icons: iconKeys()
  });
});

api.put('/home', requireUser, (req, res) => {
  const tagline = str(req.body?.tagline, 200, 'Tagline');
  const links = Array.isArray(req.body?.links) ? req.body.links : fail(400, 'Missing tiles.');
  if (links.length > 40) fail(400, 'At most 40 tiles.');
  const iconSet = new Set(iconKeys().map((i) => i.key));
  const clean = links.map((l, i) => {
    const title = str(l.title, 60, 'Tile name');
    if (!title) fail(400, `Tile ${i + 1} needs a name.`);
    const url = str(l.url, 300, 'Address');
    if (!/^https?:\/\/[^\s]+$/i.test(url)) fail(400, `"${title}" needs an address starting with https://`);
    let icon = String(l.icon || 'globe');
    if (!iconSet.has(icon) && !/^\/uploads\/[A-Za-z0-9._-]+$/.test(icon)) icon = 'globe';
    return {
      id: Number.isInteger(l.id) ? l.id : null,
      title, url,
      description: str(l.description, 200, 'Description'),
      note: str(l.note, 40, 'Note'),
      icon,
      minor: l.minor ? 1 : 0,
      hidden: l.hidden ? 1 : 0,
      position: i
    };
  });
  db.transaction(() => {
    setSetting('tagline', tagline);
    const keep = clean.filter((l) => l.id).map((l) => l.id);
    if (keep.length) db.prepare(`DELETE FROM links WHERE id NOT IN (${keep.map(() => '?').join(',')})`).run(...keep);
    else db.prepare('DELETE FROM links').run();
    const upd = db.prepare('UPDATE links SET title=@title, url=@url, description=@description, note=@note, icon=@icon, minor=@minor, hidden=@hidden, position=@position WHERE id=@id');
    const ins = db.prepare('INSERT INTO links (title, url, description, note, icon, minor, hidden, position) VALUES (@title, @url, @description, @note, @icon, @minor, @hidden, @position)');
    for (const l of clean) {
      if (l.id && upd.run(l).changes) continue;
      const { id, ...rest } = l;
      ins.run(rest);
    }
  })();
  res.json({ ok: true });
});

// ---------- accounts (admin) ----------

api.get('/users', requireUser, (req, res) => {
  const users = db.prepare(
    `SELECT u.id, u.username, u.display_name, u.role, u.disabled, u.created_at, u.last_login,
            (SELECT COUNT(*) FROM pages p WHERE p.owner_id = u.id) AS pages
     FROM users u ORDER BY u.created_at`
  ).all();
  if (req.user.role !== 'admin') {
    // Editors only need names, e.g. to see who owns a page.
    return res.json({ users: users.map((u) => ({ id: u.id, displayName: u.display_name })) });
  }
  const invites = db.prepare(
    `SELECT substr(token_hash, 1, 16) AS id, role, note, created_at, expires_at
     FROM tokens WHERE purpose = 'invite' AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC`
  ).all(now());
  res.json({
    users: users.map((u) => ({
      id: u.id, username: u.username, displayName: u.display_name, role: u.role,
      disabled: Boolean(u.disabled), createdAt: u.created_at, lastLogin: u.last_login, pages: u.pages
    })),
    invites: invites.map((i) => ({ id: i.id, role: i.role, note: i.note, createdAt: i.created_at, expiresAt: i.expires_at }))
  });
});

api.post('/invites', requireAdmin, (req, res) => {
  const role = req.body?.role === 'admin' ? 'admin' : 'editor';
  const note = str(req.body?.note, 60, 'Note');
  const token = createToken({ purpose: 'invite', role, note, createdBy: req.user.id, days: 7 });
  res.status(201).json({ url: linkFor(req, `/admin/invite/${token}`), expiresInDays: 7 });
});

api.delete('/invites/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id);
  if (!/^[a-f0-9]{16}$/.test(id)) fail(400, 'Invalid invite.');
  db.prepare("DELETE FROM tokens WHERE purpose = 'invite' AND used_at IS NULL AND substr(token_hash, 1, 16) = ?").run(id);
  res.json({ ok: true });
});

function loadUserRow(req) {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(req.params.id));
  if (!u) fail(404, 'This account does not exist.');
  return u;
}

const activeAdmins = () => db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND disabled = 0").get().n;

api.patch('/users/:id', requireAdmin, (req, res) => {
  const u = loadUserRow(req);
  const b = req.body || {};
  const role = b.role === 'admin' ? 'admin' : b.role === 'editor' ? 'editor' : u.role;
  const disabled = b.disabled == null ? u.disabled : b.disabled ? 1 : 0;
  const name = b.displayName == null ? u.display_name : str(b.displayName, 40, 'Display name') || u.display_name;
  const losesAdmin = u.role === 'admin' && !u.disabled && (role !== 'admin' || disabled);
  if (losesAdmin && activeAdmins() <= 1) fail(400, 'The site needs at least one active admin.');
  db.prepare('UPDATE users SET role = ?, disabled = ?, display_name = ? WHERE id = ?').run(role, disabled, name, u.id);
  if (disabled) dropSessions(u.id);
  res.json({ ok: true });
});

api.post('/users/:id/reset-link', requireAdmin, (req, res) => {
  const u = loadUserRow(req);
  db.prepare("DELETE FROM tokens WHERE purpose = 'reset' AND user_id = ? AND used_at IS NULL").run(u.id);
  const token = createToken({ purpose: 'reset', userId: u.id, createdBy: req.user.id, days: 2 });
  res.status(201).json({ url: linkFor(req, `/admin/reset/${token}`), expiresInDays: 2 });
});

api.delete('/users/:id', requireAdmin, (req, res) => {
  const u = loadUserRow(req);
  if (u.id === req.user.id) fail(400, "You can't delete your own account.");
  if (u.role === 'admin' && !u.disabled && activeAdmins() <= 1) fail(400, 'The site needs at least one active admin.');
  db.transaction(() => {
    // Pages stay; they move to the admin who deleted the account.
    db.prepare('UPDATE pages SET owner_id = ? WHERE owner_id = ?').run(req.user.id, u.id);
    db.prepare('DELETE FROM users WHERE id = ?').run(u.id);
  })();
  res.json({ ok: true });
});

// ---------- errors ----------

api.use((req, _res, next) => next(new HttpError(404, 'Unknown API route.')));

// eslint-disable-next-line no-unused-vars
api.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(`[api] ${req.method} ${req.originalUrl}:`, err);
  const message = status >= 500 && !(err instanceof HttpError) ? 'Something went wrong on the server.' : err.message;
  res.status(status).json({ error: message });
});
