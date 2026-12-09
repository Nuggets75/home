// Doodlepros home: public pages, the admin panel and its API in one process.

import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, UPLOAD_DIR } from './db.js';
import { loadUser, ensureSetupLink, pruneExpired } from './auth.js';
import { api } from './api.js';
import { listPublished, getPageBySlug, redirectFor, listSections, getSectionBySlug, sectionMembers, sectionsOf } from './pages.js';
import { homePage, modsIndex, modPage, notFound } from './views.js';
import { startVaultRefresh } from './vault.js';
import { cleanTmp } from './uploads.js';
import { getFile, filePath, listFiles, cleanFiles } from './files.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const ADMIN_DIR = path.join(ROOT, 'admin', 'dist');
const PORT = Number(process.env.PORT || 8080);
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');

const app = express();
app.disable('x-powered-by');
// Behind Nginx Proxy Manager: trust its X-Forwarded-* headers (one hop).
app.set('trust proxy', process.env.TRUST_PROXY ?? 1);

app.locals.publicUrl = (req) => PUBLIC_URL || `${req.protocol}://${req.get('host')}`;
app.locals.assetVersion = Date.now().toString(36);

const CSP = [
  "default-src 'self'",
  "img-src 'self' https: data: blob:",
  "media-src 'self' https: blob:",
  "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': CSP,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
  });
  next();
});

app.get('/healthz', (_req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ ok: true });
});

app.use('/assets', express.static(PUBLIC_DIR, { maxAge: '7d', index: false }));
app.use('/uploads', express.static(UPLOAD_DIR, {
  maxAge: '365d',
  immutable: true,
  index: false,
  dotfiles: 'deny',
  setHeaders(res) {
    // Uploaded files are only ever shown, never run.
    res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  }
}));
app.get('/favicon.ico', (_req, res) => res.redirect(301, '/assets/logo.svg'));
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${app.locals.publicUrl(req)}/sitemap.xml\n`);
});

app.use(loadUser);

// Test-version downloads. Always a download, never shown in the browser.
// Files of a draft page are only for logged-in editors, like the page.
app.get('/files/:id/:name', (req, res) => {
  const row = getFile(Number(req.params.id));
  if (!row || (row.page_status !== 'published' && !req.user)) return send(res, notFound(req), 404);
  res.set({
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, max-age=300'
  });
  res.download(filePath(row), row.name, { headers: { 'Content-Type': 'application/octet-stream' }, dotfiles: 'allow' }, (err) => {
    if (err && !res.headersSent) send(res, notFound(req), 404);
  });
});

app.use('/api', api);

// ---------- admin panel (single-page app) ----------

app.use('/admin', express.static(ADMIN_DIR, { index: false, redirect: false, maxAge: '7d', immutable: true }));
app.get(['/admin', '/admin/*rest'], (_req, res) => {
  const index = path.join(ADMIN_DIR, 'index.html');
  if (!fs.existsSync(index)) return res.status(503).send('The admin panel has not been built. Run: npm run build:admin');
  res.set('Cache-Control', 'no-store');
  res.sendFile(index);
});

// ---------- public pages ----------

const send = (res, page, status = 200) => {
  res.status(status).set('Cache-Control', 'no-cache').type('html').send(page);
};

app.get('/', (req, res) => {
  const links = db.prepare('SELECT * FROM links WHERE hidden = 0 ORDER BY position, id').all();
  const all = listPublished();
  // One row per section shown on the home page. With one row it can be two
  // card rows long; with several, each gets one so the page stays short.
  const homeSections = listSections().filter((s) => s.onHome);
  const perRow = homeSections.length > 1 ? 5 : 10;
  const rows = homeSections
    .map((section) => {
      const members = sectionMembers(section, all);
      return { section, mods: members.slice(0, perRow), count: members.length };
    })
    .filter((r) => r.count > 0);
  send(res, homePage(req, { links, rows, latest: all.slice(0, 10), total: all.length }));
});

app.get('/mods', (req, res) => {
  send(res, modsIndex(req, { pages: listPublished(), sections: listSections(), active: null }));
});

app.get('/mods/:section', (req, res) => {
  const section = getSectionBySlug(req.params.section.toLowerCase());
  if (!section) return send(res, notFound(req), 404);
  const sections = listSections();
  send(res, modsIndex(req, { pages: sectionMembers(section, listPublished()), sections, active: section }));
});

app.get('/sitemap.xml', (req, res) => {
  const base = app.locals.publicUrl(req);
  const urls = ['/', '/mods', ...listSections().map((s) => `/mods/${s.slug}`), ...listPublished().map((p) => `/${p.slug}`)];
  res.type('application/xml').send(
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((u) => `  <url><loc>${base}${u}</loc></url>`).join('\n')}\n</urlset>\n`
  );
});

app.get('/:slug', (req, res) => {
  const raw = req.params.slug;
  const slug = raw.toLowerCase();
  if (slug !== raw && /^[a-z0-9-]+$/.test(slug)) return res.redirect(301, `/${slug}`);
  const page = getPageBySlug(slug);
  if (!page) {
    const moved = redirectFor(slug);
    if (moved) return res.redirect(301, `/${moved}`);
    return send(res, notFound(req), 404);
  }
  const isDraft = page.status !== 'published';
  if (isDraft && !req.user) return send(res, notFound(req), 404);
  const listedIn = isDraft ? [] : sectionsOf(page);
  const files = listFiles(page.id);
  const more = page.ownerId
    ? listPublished().filter((p) => p.ownerId === page.ownerId && p.id !== page.id).slice(0, 5)
    : [];
  send(res, modPage(req, { page, listedIn, files, more, isDraft }));
});

app.use((req, res) => send(res, notFound(req), 404));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
  console.error(`[web] ${req.method} ${req.originalUrl}:`, err);
  res.status(500).type('text/plain').send('Something went wrong on the server.');
});

const server = app.listen(PORT, () => {
  console.log(`dp-home listening on port ${PORT}`);
  ensureSetupLink(PUBLIC_URL || `http://localhost:${PORT}`);
  startVaultRefresh();
  pruneExpired();
  cleanTmp();
  cleanFiles();
  setInterval(() => { pruneExpired(); cleanTmp(); cleanFiles(); }, 6 * 3600_000).unref();
});

// Big test-version uploads can take a while on a slow connection. Node's
// default cuts a request off after 5 minutes; allow an hour.
server.requestTimeout = 60 * 60_000;
