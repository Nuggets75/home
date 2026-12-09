// Test-version files on mod pages: builds people can grab to test something
// before it's in the vault. Any file type, served only as a download.
//
// They live in FILES_DIR, separate from images and the database, so that
// folder can be its own volume on a bigger drive. Each page can hold up to
// MAX_FILES_MB_PER_PAGE in total.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import { db, now } from './db.js';

export const FILES_DIR = path.resolve(process.env.FILES_DIR || '/files');
export const PAGE_LIMIT = Number(process.env.MAX_FILES_MB_PER_PAGE || 1024) * 1024 * 1024;
const TMP_DIR = path.join(FILES_DIR, '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

export const receiveFile = multer({
  dest: TMP_DIR,
  limits: { fileSize: PAGE_LIMIT, files: 1, fields: 3 }
}).single('file');

export class FileError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

export const mb = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const limitText = () => mb(PAGE_LIMIT);

/** Bytes already used by a page's files. */
export function usedBy(pageId) {
  return db.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM page_files WHERE page_id = ?').get(pageId).n;
}

export function listFiles(pageId) {
  return db.prepare('SELECT id, name, size, note, created_at FROM page_files WHERE page_id = ? ORDER BY created_at DESC, id DESC')
    .all(pageId)
    .map(shape);
}

function shape(r) {
  return { id: r.id, name: r.name, size: r.size, note: r.note, createdAt: r.created_at, url: `/files/${r.id}/${encodeURIComponent(r.name)}` };
}

/** Keep the visible name readable but harmless: no folders, no control characters. */
function cleanName(name) {
  const base = String(name || 'file').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"]/g, '').trim();
  return (base || 'file').slice(0, 150);
}

/** Store a received multer file on a page. Enforces the per-page total. */
export async function storePageFile(pageId, file, note, userId) {
  if (!file) throw new FileError('No file was sent.');
  try {
    if (file.size === 0) throw new FileError('This file is empty.');
    const name = cleanName(file.originalname);
    const ext = (path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,10}$/) || [''])[0];
    const stored = `${Date.now().toString(36)}-${crypto.randomBytes(8).toString('hex')}${ext}`;
    // Check and record in one transaction, so two uploads at once can't
    // both squeeze under the limit.
    const row = db.transaction(() => {
      const used = usedBy(pageId);
      if (used + file.size > PAGE_LIMIT) {
        throw new FileError(`This page already has ${mb(used)} of test files. With ${name} (${mb(file.size)}) it would go over the ${limitText()} limit. Delete an older file first.`, 413);
      }
      const info = db.prepare(
        'INSERT INTO page_files (page_id, file, name, size, note, owner_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      ).run(pageId, stored, name, file.size, String(note || '').trim().slice(0, 200), userId, now());
      return db.prepare('SELECT * FROM page_files WHERE id = ?').get(info.lastInsertRowid);
    })();
    try {
      await fsp.rename(file.path, path.join(FILES_DIR, stored));
    } catch (err) {
      db.prepare('DELETE FROM page_files WHERE id = ?').run(row.id);
      throw err;
    }
    return shape(row);
  } finally {
    fsp.rm(file.path, { force: true }).catch(() => {});
  }
}

export function getFile(id) {
  return db.prepare(
    `SELECT f.*, p.status AS page_status FROM page_files f JOIN pages p ON p.id = f.page_id WHERE f.id = ?`
  ).get(id);
}

export const filePath = (row) => path.join(FILES_DIR, row.file);

export async function deleteFile(id) {
  const row = db.prepare('SELECT * FROM page_files WHERE id = ?').get(id);
  if (!row) return null;
  db.prepare('DELETE FROM page_files WHERE id = ?').run(id);
  await fsp.rm(filePath(row), { force: true }).catch(() => {});
  return row;
}

/** Files of a page, to remove from disk after the page itself is deleted. */
export function pageFileRows(pageId) {
  return db.prepare('SELECT * FROM page_files WHERE page_id = ?').all(pageId);
}

export async function removeFromDisk(rows) {
  for (const r of rows) await fsp.rm(filePath(r), { force: true }).catch(() => {});
}

/** Remove leftovers: temp files from cut-off uploads, files no page knows about. */
export async function cleanFiles() {
  const cutoff = Date.now() - 6 * 3600_000;
  for (const e of await fsp.readdir(TMP_DIR).catch(() => [])) {
    const p = path.join(TMP_DIR, e);
    const st = await fsp.stat(p).catch(() => null);
    if (st && st.mtimeMs < cutoff) await fsp.rm(p, { force: true }).catch(() => {});
  }
  // Only names this site generates, so nothing else that ends up in the
  // folder (for example on a shared drive) is ever touched.
  const ours = /^[0-9a-z]+-[0-9a-f]{16}(\.[a-z0-9]{1,10})?$/;
  const known = new Set(db.prepare('SELECT file FROM page_files').all().map((r) => r.file));
  for (const e of await fsp.readdir(FILES_DIR).catch(() => [])) {
    if (!ours.test(e) || known.has(e)) continue;
    const p = path.join(FILES_DIR, e);
    const st = await fsp.stat(p).catch(() => null);
    if (st && st.isFile() && st.mtimeMs < cutoff) await fsp.rm(p, { force: true }).catch(() => {});
  }
}
