// SQLite storage. One file in DATA_DIR, opened once for the whole process.
// Schema changes go into MIGRATIONS as new entries; never edit an old one,
// because existing databases have already run it.

import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { DEFAULT_LINKS } from './defaults.js';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || '/data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'home.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const MIGRATIONS = [
  // 1: everything the first release needs
  `
  CREATE TABLE users (
    id           INTEGER PRIMARY KEY,
    username     TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    pass_hash    TEXT NOT NULL,
    role         TEXT NOT NULL CHECK (role IN ('admin', 'editor')),
    disabled     INTEGER NOT NULL DEFAULT 0,
    created_at   INTEGER NOT NULL,
    last_login   INTEGER
  );

  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  -- One-time links: 'setup' (first admin), 'invite' (new account), 'reset' (new password)
  CREATE TABLE tokens (
    token_hash TEXT PRIMARY KEY,
    purpose    TEXT NOT NULL CHECK (purpose IN ('setup', 'invite', 'reset')),
    role       TEXT,
    user_id    INTEGER REFERENCES users(id) ON DELETE CASCADE,
    note       TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    used_at    INTEGER,
    used_by    INTEGER REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE uploads (
    id         INTEGER PRIMARY KEY,
    file       TEXT NOT NULL UNIQUE,
    original   TEXT,
    mime       TEXT NOT NULL,
    size       INTEGER NOT NULL,
    width      INTEGER,
    height     INTEGER,
    owner_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE pages (
    id               INTEGER PRIMARY KEY,
    slug             TEXT NOT NULL UNIQUE,
    title            TEXT NOT NULL,
    kind             TEXT NOT NULL DEFAULT 'mod' CHECK (kind IN ('mod', 'group')),
    summary          TEXT NOT NULL DEFAULT '',
    body_json        TEXT,
    body_html        TEXT NOT NULL DEFAULT '',
    icon             TEXT,
    mod_type         TEXT NOT NULL DEFAULT '',
    tags             TEXT NOT NULL DEFAULT '',
    credits          TEXT NOT NULL DEFAULT '',
    version_label    TEXT NOT NULL DEFAULT '',
    vault_mod_id     INTEGER,
    vault_json       TEXT,
    vault_checked_at INTEGER,
    status           TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    featured         INTEGER NOT NULL DEFAULT 0,
    owner_id         INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at       INTEGER NOT NULL,
    updated_at       INTEGER NOT NULL,
    published_at     INTEGER
  );

  -- Old slugs keep working after a rename, so links in vault descriptions never break.
  CREATE TABLE slug_history (
    slug    TEXT PRIMARY KEY,
    page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE
  );

  CREATE TABLE group_items (
    group_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    page_id  INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (group_id, page_id)
  );

  CREATE TABLE links (
    id          INTEGER PRIMARY KEY,
    title       TEXT NOT NULL,
    url         TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon        TEXT NOT NULL DEFAULT 'globe',
    note        TEXT NOT NULL DEFAULT '',
    minor       INTEGER NOT NULL DEFAULT 0,
    hidden      INTEGER NOT NULL DEFAULT 0,
    position    INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE INDEX pages_status ON pages(status, updated_at);
  CREATE INDEX pages_owner ON pages(owner_id);
  CREATE INDEX sessions_user ON sessions(user_id);
  `,

  // 2: sections replace "group of mods" pages. A section is a heading with
  // mods under it, filled automatically (made by someone, UI or sim) or by
  // hand. Every page is a mod now; the "featured" flag goes too, a
  // hand-picked section does that job.
  (d) => {
    d.exec(`
      CREATE TABLE sections (
        id          INTEGER PRIMARY KEY,
        slug        TEXT NOT NULL UNIQUE,
        title       TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        mode        TEXT NOT NULL DEFAULT 'auto' CHECK (mode IN ('auto', 'picked')),
        owner_id    INTEGER REFERENCES users(id) ON DELETE SET NULL,
        mod_type    TEXT NOT NULL DEFAULT '' CHECK (mod_type IN ('', 'UI', 'SIM')),
        on_home     INTEGER NOT NULL DEFAULT 1,
        position    INTEGER NOT NULL DEFAULT 0,
        created_at  INTEGER NOT NULL,
        updated_at  INTEGER NOT NULL
      );
      CREATE TABLE section_items (
        section_id INTEGER NOT NULL REFERENCES sections(id) ON DELETE CASCADE,
        page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
        position   INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (section_id, page_id)
      );
    `);
    // Old group pages become hand-picked sections with the same mods.
    const groups = d.prepare("SELECT id, slug, title FROM pages WHERE kind = 'group'").all();
    const insSection = d.prepare(
      `INSERT INTO sections (slug, title, mode, position, created_at, updated_at) VALUES (?, ?, 'picked', ?, ?, ?)`
    );
    const insItem = d.prepare('INSERT INTO section_items (section_id, page_id, position) SELECT ?, page_id, position FROM group_items WHERE group_id = ?');
    groups.forEach((g, i) => {
      const info = insSection.run(g.slug, g.title, i, Date.now(), Date.now());
      insItem.run(info.lastInsertRowid, g.id);
    });
    d.exec(`
      DROP TABLE group_items;
      ALTER TABLE pages DROP COLUMN kind;
      ALTER TABLE pages DROP COLUMN featured;
    `);
  },

  // 3: who made a section, shown in the Sections list.
  `ALTER TABLE sections ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;`,

  // 4: test-version files attached to a mod page (stored in FILES_DIR).
  `
  CREATE TABLE page_files (
    id         INTEGER PRIMARY KEY,
    page_id    INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
    file       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL,
    size       INTEGER NOT NULL,
    note       TEXT NOT NULL DEFAULT '',
    owner_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX page_files_page ON page_files(page_id);
  `
];

function migrate() {
  const current = db.pragma('user_version', { simple: true });
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      const m = MIGRATIONS[v];
      if (typeof m === 'function') m(db);
      else db.exec(m);
      db.pragma(`user_version = ${v + 1}`);
    })();
  }
  if (current === 0) seed();
}

function seed() {
  const insert = db.prepare(
    `INSERT INTO links (title, url, description, icon, note, minor, position)
     VALUES (@title, @url, @description, @icon, @note, @minor, @position)`
  );
  db.transaction(() => {
    DEFAULT_LINKS.forEach((l, i) => insert.run({ note: '', minor: 0, ...l, position: i }));
    setSetting('tagline', 'Web tools and mods for Forged Alliance Forever, made by the DP clan.');
  })();
}

export function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

export const now = () => Date.now();

migrate();
