// Image and video uploads for page bodies and mod icons.
//
// Files are written to a temp file first, identified by their first bytes
// (not by name or by what the browser claims), then moved into /uploads under
// a random name. Big images are scaled down to 2400 px and JPEGs are
// re-encoded, which also drops their EXIF data (camera, GPS).

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import { db, now, UPLOAD_DIR } from './db.js';

const MAX_IMAGE_MB = Number(process.env.MAX_IMAGE_MB || 25);
const MAX_VIDEO_MB = Number(process.env.MAX_VIDEO_MB || 500);
const MAX_WIDTH = 2400;
const TMP_DIR = path.join(UPLOAD_DIR, '.tmp');
fs.mkdirSync(TMP_DIR, { recursive: true });

export const uploadLimits = { imageMb: MAX_IMAGE_MB, videoMb: MAX_VIDEO_MB };

export const receive = multer({
  dest: TMP_DIR,
  limits: { fileSize: Math.max(MAX_IMAGE_MB, MAX_VIDEO_MB) * 1024 * 1024, files: 1, fields: 5 }
}).single('file');

async function sniff(file) {
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(32);
    await fh.read(buf, 0, 32, 0);
    const hex = buf.toString('hex');
    const ascii = buf.toString('latin1');
    if (hex.startsWith('89504e470d0a1a0a')) return { kind: 'image', ext: 'png', mime: 'image/png' };
    if (hex.startsWith('ffd8ff')) return { kind: 'image', ext: 'jpg', mime: 'image/jpeg' };
    if (ascii.startsWith('GIF87a') || ascii.startsWith('GIF89a')) return { kind: 'image', ext: 'gif', mime: 'image/gif' };
    if (ascii.startsWith('RIFF') && ascii.slice(8, 12) === 'WEBP') return { kind: 'image', ext: 'webp', mime: 'image/webp' };
    if (ascii.slice(4, 8) === 'ftyp') {
      const brand = ascii.slice(8, 12);
      if (brand === 'avif' || brand === 'avis') return { kind: 'image', ext: 'avif', mime: 'image/avif' };
      if (brand === 'qt  ') return { kind: 'video', ext: 'mov', mime: 'video/quicktime' };
      if (/^(heic|heix|mif1|msf1)$/.test(brand)) return null;
      return { kind: 'video', ext: 'mp4', mime: 'video/mp4' };
    }
    if (hex.startsWith('1a45dfa3')) return { kind: 'video', ext: 'webm', mime: 'video/webm' };
    return null;
  } finally {
    await fh.close();
  }
}

const randomName = (ext) => `${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${ext}`;

class UploadError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** Process one received multer file. Returns the stored upload row. */
export async function storeUpload(file, userId) {
  if (!file) throw new UploadError('No file was sent.');
  try {
    const type = await sniff(file.path);
    if (!type) {
      throw new UploadError('This file type is not supported. Use PNG, JPG, GIF, WebP or AVIF for images, MP4 or WebM for videos.');
    }
    const limitMb = type.kind === 'image' ? MAX_IMAGE_MB : MAX_VIDEO_MB;
    if (file.size > limitMb * 1024 * 1024) {
      throw new UploadError(`${type.kind === 'image' ? 'Images' : 'Videos'} can be at most ${limitMb} MB.`, 413);
    }

    let { ext, mime } = type;
    let width = null;
    let height = null;
    let finalTmp = file.path;

    if (type.kind === 'image' && ext !== 'gif') {
      const img = sharp(file.path, { failOn: 'error' });
      const meta = await img.metadata();
      const tooWide = (meta.width || 0) > MAX_WIDTH;
      const heavyPng = ext === 'png' && file.size > 1.5 * 1024 * 1024;
      if (ext === 'jpg' || tooWide || heavyPng) {
        let pipe = sharp(file.path).rotate().resize({ width: MAX_WIDTH, withoutEnlargement: true });
        if (ext === 'jpg') pipe = pipe.jpeg({ quality: 86, mozjpeg: true });
        else if (ext === 'png' || ext === 'webp') { pipe = pipe.webp({ quality: 90 }); ext = 'webp'; mime = 'image/webp'; }
        else if (ext === 'avif') pipe = pipe.avif({ quality: 60 });
        finalTmp = `${file.path}.out`;
        const info = await pipe.toFile(finalTmp);
        width = info.width;
        height = info.height;
      } else {
        width = meta.width || null;
        height = meta.height || null;
      }
    } else if (type.kind === 'image') {
      const meta = await sharp(file.path, { animated: true }).metadata().catch(() => ({}));
      width = meta.width || null;
      height = meta.pageHeight || meta.height || null;
    }

    const name = randomName(ext);
    await fsp.rename(finalTmp, path.join(UPLOAD_DIR, name));
    const size = (await fsp.stat(path.join(UPLOAD_DIR, name))).size;
    const original = String(file.originalname || '').slice(0, 200);
    const info = db.prepare(
      `INSERT INTO uploads (file, original, mime, size, width, height, owner_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(name, original, mime, size, width, height, userId, now());
    return {
      id: info.lastInsertRowid,
      url: `/uploads/${name}`,
      kind: type.kind,
      mime, size, width, height, original
    };
  } catch (err) {
    if (err instanceof UploadError) throw err;
    if (/unsupported image format|Input file|corrupt|VipsJpeg|pngload|bad seek/i.test(err.message || '')) {
      throw new UploadError('This image could not be read. It may be damaged.');
    }
    throw err;
  } finally {
    fsp.rm(file.path, { force: true }).catch(() => {});
    fsp.rm(`${file.path}.out`, { force: true }).catch(() => {});
  }
}

/** Remove temp files left behind by a crash. */
export async function cleanTmp() {
  const entries = await fsp.readdir(TMP_DIR).catch(() => []);
  const cutoff = Date.now() - 3600_000;
  for (const e of entries) {
    const p = path.join(TMP_DIR, e);
    const st = await fsp.stat(p).catch(() => null);
    if (st && st.mtimeMs < cutoff) await fsp.rm(p, { force: true }).catch(() => {});
  }
}
