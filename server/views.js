// Server-rendered public pages. Plain HTML, no client framework: pages load
// fast, and link previews (Discord, the FAF forum) see real titles, text and
// icons.

import { getSetting } from './db.js';
import { iconSvg } from './icons.js';
import { renderBody } from './sanitize.js';

// ---------- tiny HTML templating ----------

class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(String(s ?? ''));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function fmt(v) {
  if (v == null || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(fmt).join('');
  if (v instanceof Raw) return v.s;
  return esc(v);
}

export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += fmt(vals[i]); });
  return raw(out);
}

// ---------- helpers ----------

const dateFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Europe/Berlin' });
export const formatDate = (ms) => (ms ? dateFmt.format(new Date(ms)) : '');

const DAY = 86400_000;
function updatedText(ms) {
  if (!ms) return '';
  const days = Math.floor((Date.now() - ms) / DAY);
  if (days <= 0) return 'Updated today';
  if (days === 1) return 'Updated yesterday';
  if (days < 14) return `Updated ${days} days ago`;
  return `Updated ${formatDate(ms)}`;
}
const isRecent = (ms) => ms && Date.now() - ms < 7 * DAY;

function hostOf(url) {
  try { return new URL(url).host.replace(/^www\./, ''); } catch { return url; }
}

function initials(title) {
  const words = String(title).replace(/^(delis?|nuggets'?s?)\s+/i, '').split(/\s+/).filter(Boolean);
  return (words.slice(0, 2).map((w) => w[0]).join('') || '?').toUpperCase();
}

export function modIcon(page, cls = 'mod-icon') {
  if (page.icon) {
    return html`<img class="${cls}" src="${page.icon}" alt="" loading="lazy" decoding="async">`;
  }
  return html`<span class="${cls} mod-icon-blank" aria-hidden="true">${initials(page.title)}</span>`;
}

const typeLabel = (p) => (p.modType === 'Sim' ? 'Sim mod' : p.modType === 'UI' ? 'UI mod' : 'Mod');

// ---------- layout ----------

export function layout(req, { title, description = '', image = '', path = '/', body, active = '', bare = false, noindex = false }) {
  const base = req.app.locals.publicUrl(req);
  const fullTitle = title ? `${title} | Doodlepros` : 'Doodlepros';
  const desc = description || getSetting('tagline');
  const img = image ? (image.startsWith('http') ? image : `${base}${image}`) : `${base}/assets/og.png`;
  const nav = (href, label, key) =>
    html`<a href="${href}"${active === key ? raw(' aria-current="page"') : ''}>${label}</a>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(fullTitle)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#1b1820">
${noindex ? '<meta name="robots" content="noindex">' : ''}
<link rel="icon" href="/assets/logo.svg" type="image/svg+xml">
<link rel="preload" href="/assets/fonts/saira-latin-standard-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/assets/css/site.css?v=${req.app.locals.assetVersion}">
<meta property="og:site_name" content="Doodlepros">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title || 'Doodlepros')}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(base + path)}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary">
<script src="/assets/js/site.js?v=${req.app.locals.assetVersion}" defer></script>
</head>
<body${bare ? ' class="bare"' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header class="top">
  <div class="top-inner">
    <a class="brand" href="/"><img src="/assets/logo.svg" alt="" width="34" height="34"><span>Doodlepros</span></a>
    <nav class="top-nav" aria-label="Main">
      ${fmt(nav('/#tools', 'Tools', 'tools'))}
      ${fmt(nav('/mods', 'Mods', 'mods'))}
    </nav>
  </div>
</header>
<main id="main">
${fmt(body)}
</main>
<footer class="foot">
  <div class="foot-inner">
    <p><img src="/assets/logo.svg" alt="" width="22" height="22"> Doodlepros, a Forged Alliance Forever clan.</p>
    <p class="foot-links"><a href="/mods">All mods</a><a href="/admin" rel="nofollow">Editor login</a></p>
  </div>
</footer>
</body>
</html>`;
}

// ---------- shared pieces ----------

function modCard(p, { showOwner = true } = {}) {
  const recent = isRecent(p.releasedAt || p.updated);
  return html`
  <li class="card" data-search="${`${p.title} ${p.summary} ${p.ownerName} ${p.tags.join(' ')}`.toLowerCase()}">
    <a href="/${p.slug}">
      ${modIcon(p)}
      <span class="card-text">
        <span class="card-title">${p.title}</span>
        ${showOwner ? html`<span class="card-by">by ${p.ownerName}</span>` : ''}
        <span class="card-facts">
          <span>${typeLabel(p)}</span>
          ${p.version ? html`<span>v${p.version.replace(/^v/i, '')}</span>` : ''}
          ${recent ? html`<span class="fresh">${updatedText(p.releasedAt || p.updated)}</span>` : ''}
        </span>
      </span>
    </a>
  </li>`;
}

function modGrid(pages, opts) {
  return html`<ul class="cards" role="list">${pages.map((p) => modCard(p, opts))}</ul>`;
}

function toolTile(link) {
  const icon = link.icon && link.icon.startsWith('/uploads/')
    ? html`<img src="${link.icon}" alt="" width="28" height="28">`
    : raw(iconSvg(link.icon));
  return html`
  <li class="tool${link.minor ? ' tool-minor' : ''}">
    <a href="${link.url}" rel="noopener">
      <span class="tool-icon">${icon}</span>
      <span class="tool-text">
        <span class="tool-title">${link.title}</span>
        ${link.description ? html`<span class="tool-desc">${link.description}</span>` : ''}
        <span class="tool-host">${hostOf(link.url)}${link.note ? html`<span class="tool-note">${link.note}</span>` : ''}</span>
      </span>
    </a>
  </li>`;
}

// ---------- pages ----------

export function homePage(req, { links, rows, latest, total }) {
  const main = links.filter((l) => !l.minor);
  const minor = links.filter((l) => l.minor);
  const tagline = getSetting('tagline');
  const body = html`
  <section class="hero">
    <div class="hero-inner">
      <svg class="hero-logo" viewBox="0 0 100 100" aria-hidden="true">
        <image href="/assets/logo-mesh.svg" width="100" height="100"/>
        <g class="hero-letters" fill="none" stroke="#343434" stroke-width="3.4">
          <circle cx="31.3" cy="51" r="13.3" pathLength="100"/>
          <path d="M44.6 25.5V64.3" pathLength="100"/>
          <circle cx="68.7" cy="51" r="13.3" pathLength="100"/>
          <path d="M55.4 37.7V78.5" pathLength="100"/>
        </g>
      </svg>
      <div class="hero-text">
        <h1>Doodlepros</h1>
        <p>${tagline}</p>
      </div>
    </div>
  </section>

  <section class="section" id="tools" aria-labelledby="tools-h">
    <div class="section-head"><h2 id="tools-h">Tools</h2></div>
    <ul class="tools" role="list">${main.map(toolTile)}</ul>
    ${minor.length ? html`
    <div class="tools-minor">
      <h3>For mod makers</h3>
      <ul class="tools" role="list">${minor.map(toolTile)}</ul>
    </div>` : ''}
  </section>

  ${rows.length
    ? rows.map((r, i) => html`
  <section class="section" aria-labelledby="sec-${i}">
    <div class="section-head">
      <h2 id="sec-${i}">${r.section.title}</h2>
      ${r.count > r.mods.length ? html`<a class="more" href="/mods/${r.section.slug}">All ${r.count}</a>` : ''}
    </div>
    ${r.section.description ? html`<p class="section-desc">${r.section.description}</p>` : ''}
    ${modGrid(r.mods)}
  </section>`)
    : html`
  <section class="section" aria-labelledby="mods-h">
    <div class="section-head">
      <h2 id="mods-h">Mods</h2>
      ${total > latest.length ? html`<a class="more" href="/mods">All ${total} mods</a>` : ''}
    </div>
    ${latest.length ? modGrid(latest) : html`<p class="empty">The first mod pages are on their way.</p>`}
  </section>`}
  ${rows.length && total ? html`
  <section class="section all-mods-link"><a class="btn" href="/mods">Browse all ${total} mods</a></section>` : ''}`;
  return layout(req, { body, active: 'home', path: '/' });
}

export function modsIndex(req, { pages, sections, active }) {
  const title = active ? active.title : 'Mods';
  const lede = active
    ? active.description || ''
    : 'Mods made by DP members. Install them from the mod vault in the FAF client.';
  const chip = (href, label, on) => html`<a class="chip-link" href="${href}"${on ? raw(' aria-current="page"') : ''}>${label}</a>`;
  const body = html`
  <section class="section index-head">
    ${active ? html`<nav class="crumbs" aria-label="Breadcrumb"><a href="/mods">All mods</a></nav>` : ''}
    <h1>${title}</h1>
    ${lede ? html`<p class="lede">${lede}</p>` : ''}
    ${sections.length ? html`
    <nav class="chips" aria-label="Sections">
      ${chip('/mods', 'All', !active)}
      ${sections.map((s) => chip(`/mods/${s.slug}`, s.title, active && active.id === s.id))}
    </nav>` : ''}
    ${pages.length > 6 ? html`
    <form class="filters" role="search" data-filters>
      <label class="search">
        <span class="sr">Search these mods</span>
        <input type="search" name="q" placeholder="Search ${active ? 'this section' : 'mods'}" autocomplete="off">
      </label>
    </form>` : ''}
  </section>
  <section class="section section-tight">
    ${pages.length ? modGrid(pages) : html`<p class="empty">${active ? 'No mods in this section yet.' : 'No mod pages yet.'}</p>`}
    <p class="empty" data-no-results hidden>No mods match. Try another word.</p>
  </section>`;
  return layout(req, {
    title,
    description: active ? active.description || `${title}: mods by the DP clan for Forged Alliance Forever.` : 'Mods made by DP clan members for Forged Alliance Forever.',
    body,
    active: 'mods',
    path: active ? `/mods/${active.slug}` : '/mods'
  });
}

function fileSize(n) {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(1)} GB`;
  return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

function testFiles(files) {
  return html`
      <section class="test-files" aria-labelledby="test-h">
        <h2 id="test-h">Test versions</h2>
        <p>Builds for testing that aren't in the vault yet.</p>
        <ul role="list">
          ${files.map((f) => html`
          <li>
            <div class="tf-text">
              <strong>${f.name}</strong>
              ${f.note ? html`<span class="tf-note">${f.note}</span>` : ''}
              <span class="tf-meta">${fileSize(f.size)}, uploaded ${formatDate(f.createdAt)}</span>
            </div>
            <a class="btn btn-small" href="${f.url}" download rel="nofollow">Download</a>
          </li>`)}
        </ul>
      </section>`;
}

export function modPage(req, { page, listedIn, files = [], more, isDraft }) {
  const v = page.vault;
  const releasedText = page.releasedAt ? formatDate(page.releasedAt) : formatDate(page.editedAt);
  const vaultName = v?.name || '';
  const body = html`
  ${isDraft ? html`<div class="draft-bar">Draft. Only editors can see this page until it is published.</div>` : ''}
  <article class="mod">
    <header class="mod-head">
      <nav class="crumbs" aria-label="Breadcrumb"><a href="/mods">Mods</a></nav>
      <div class="mod-title">
        ${modIcon(page, 'mod-icon mod-icon-lg')}
        <div>
          <h1>${page.title}</h1>
          <p class="byline">by ${page.ownerName}${page.credits ? html`<span class="credits">${page.credits}</span>` : ''}</p>
        </div>
      </div>
      ${page.summary ? html`<p class="mod-summary">${page.summary}</p>` : ''}
      <dl class="facts">
        <div><dt>Type</dt><dd>${typeLabel(page)}</dd></div>
        ${page.version ? html`<div><dt>Version</dt><dd>${page.version.replace(/^v/i, '')}</dd></div>` : ''}
        <div><dt>${page.releasedAt ? 'Released' : 'Updated'}</dt><dd class="${isRecent(page.releasedAt || page.editedAt) ? 'fresh' : ''}">${releasedText}</dd></div>
      </dl>
      <div class="actions">
        ${v?.download ? html`<a class="btn btn-primary" href="${v.download}" rel="nofollow">Download version ${v.version}</a>` : ''}
        ${v?.repository && /^https:\/\//.test(v.repository) ? html`<a class="btn" href="${v.repository}" rel="noopener nofollow">Source code</a>` : ''}
        <button type="button" class="btn" data-copy="${req.app.locals.publicUrl(req)}/${page.slug}">Copy link to this page</button>
      </div>
      ${vaultName ? html`<p class="vault-hint">In the FAF client, open the mod vault and search for <strong>${vaultName}</strong>.</p>` : ''}
      ${files.length ? testFiles(files) : ''}
      ${page.tags.length ? html`<ul class="tags" role="list" aria-label="Tags">${page.tags.map((t) => html`<li>${t}</li>`)}</ul>` : ''}
      ${listedIn.length ? html`<p class="listed-in">Listed in ${listedIn.map((sec) => html`<a class="chip-link" href="/mods/${sec.slug}">${sec.title}</a>`)}</p>` : ''}
    </header>

    ${page.bodyHtml ? html`<div class="prose">${raw(renderBody(page.bodyHtml))}</div>` : ''}

    ${more.length ? html`
    <section class="related" aria-labelledby="more-h">
      <h2 id="more-h">More by ${page.ownerName}</h2>
      ${modGrid(more, { showOwner: false })}
    </section>` : ''}
  </article>`;
  return layout(req, {
    title: page.title,
    description: page.summary || `${typeLabel(page)} by ${page.ownerName} for Forged Alliance Forever.`,
    image: page.icon,
    path: `/${page.slug}`,
    body,
    active: 'mods',
    noindex: isDraft
  });
}

export function notFound(req) {
  const body = html`
  <section class="section notfound">
    <h1>Nothing here</h1>
    <p>There's no page at <code>${req.path}</code>. It may have been renamed or never published.</p>
    <p><a class="btn" href="/mods">Browse all mods</a></p>
  </section>`;
  return layout(req, { title: 'Not found', body, noindex: true });
}
