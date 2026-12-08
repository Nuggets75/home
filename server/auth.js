// Accounts, sessions and one-time links (setup, invite, password reset).
//
// Passwords: scrypt from node:crypto, no native add-on needed.
// Sessions and one-time links: random tokens; only their SHA-256 is stored,
// so a leaked database can't be used to log in or redeem a link.

import crypto from 'node:crypto';
import { db, now } from './db.js';

const SESSION_DAYS = 30;
const COOKIE = 'dp_session';
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export const MIN_PASSWORD = 10;

// ---------- passwords ----------

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p)
  });
  return crypto.timingSafeEqual(key, expected);
}

// A hash to compare against when the username doesn't exist, so a login for a
// missing user takes as long as one with a wrong password.
const DUMMY_HASH = hashPassword(crypto.randomBytes(12).toString('hex'));

export function checkPasswordRules(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    return `Use at least ${MIN_PASSWORD} characters.`;
  }
  if (password.length > 200) return 'Use at most 200 characters.';
  return null;
}

export function checkUsername(username) {
  if (typeof username !== 'string' || !/^[A-Za-z0-9_.-]{2,32}$/.test(username)) {
    return 'Use 2 to 32 letters, digits, dots, dashes or underscores.';
  }
  return null;
}

// ---------- tokens ----------

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');

/** Create a one-time link token. Returns the raw token (shown once). */
export function createToken({ purpose, role = null, userId = null, note = '', createdBy = null, days = 7 }) {
  const token = newToken();
  db.prepare(
    `INSERT INTO tokens (token_hash, purpose, role, user_id, note, created_by, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(sha256(token), purpose, role, userId, note, createdBy, now(), now() + days * 86400_000);
  return token;
}

/** Look up a usable token of the given purpose, or null. */
export function findToken(token, purpose) {
  if (typeof token !== 'string' || token.length < 10) return null;
  const row = db.prepare('SELECT * FROM tokens WHERE token_hash = ? AND purpose = ?').get(sha256(token), purpose);
  if (!row || row.used_at || row.expires_at < now()) return null;
  return row;
}

export function useToken(token, userId) {
  db.prepare('UPDATE tokens SET used_at = ?, used_by = ? WHERE token_hash = ?').run(now(), userId, sha256(token));
}

/**
 * First start: if there is no account yet, make sure a setup link exists and
 * print it to the container log. The link is printed on every start until it
 * is used, so a restart never loses it.
 */
export function ensureSetupLink(baseUrl) {
  const users = db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  if (users > 0) return null;
  db.prepare("DELETE FROM tokens WHERE purpose = 'setup'").run();
  const token = createToken({ purpose: 'setup', role: 'admin', days: 365 });
  const url = `${baseUrl.replace(/\/$/, '')}/admin/setup/${token}`;
  const line = '='.repeat(72);
  console.log(`\n${line}\nNo admin account yet. Create yours here (one-time link):\n\n  ${url}\n\nIf you open the site under another address, keep the part after /admin/.\n${line}\n`);
  return url;
}

// ---------- sessions ----------

export function createSession(res, req, userId) {
  const token = newToken();
  const expires = now() + SESSION_DAYS * 86400_000;
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
    .run(sha256(token), userId, now(), expires);
  db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(now(), userId);
  res.cookie(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: req.secure,
    path: '/',
    maxAge: SESSION_DAYS * 86400_000
  });
}

export function destroySession(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
  res.clearCookie(COOKIE, { path: '/' });
}

/** Log a user out everywhere (after a password change or reset). */
export function dropSessions(userId, keepReq = null) {
  const keep = keepReq ? readCookie(keepReq, COOKIE) : null;
  if (keep) {
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, sha256(keep));
  } else {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

/** Express middleware: sets req.user when the session cookie is valid. */
export function loadUser(req, _res, next) {
  req.user = null;
  const token = readCookie(req, COOKIE);
  if (token) {
    const row = db.prepare(
      `SELECT u.id, u.username, u.display_name, u.role, u.disabled, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
    ).get(sha256(token));
    if (row && row.expires_at > now() && !row.disabled) {
      req.user = { id: row.id, username: row.username, displayName: row.display_name, role: row.role };
    }
  }
  next();
}

export function publicUser(u) {
  return u && { id: u.id, username: u.username, displayName: u.displayName ?? u.display_name, role: u.role };
}

export function login(username, password) {
  const row = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || ''));
  const ok = verifyPassword(String(password || ''), row ? row.pass_hash : DUMMY_HASH);
  if (!row || !ok || row.disabled) return null;
  return row;
}

export function pruneExpired() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now());
  db.prepare('DELETE FROM tokens WHERE expires_at < ? AND used_at IS NULL').run(now() - 30 * 86400_000);
}

// ---------- login rate limit ----------
// 10 failed attempts per IP per 15 minutes. In memory: a restart resets it,
// which is fine for a site with a handful of accounts.

const attempts = new Map();
const WINDOW = 15 * 60_000;
const MAX_FAILS = 10;

export function loginBlocked(ip) {
  const a = attempts.get(ip);
  if (!a) return false;
  if (Date.now() - a.first > WINDOW) { attempts.delete(ip); return false; }
  return a.count >= MAX_FAILS;
}

export function loginFailed(ip) {
  const a = attempts.get(ip);
  if (!a || Date.now() - a.first > WINDOW) attempts.set(ip, { first: Date.now(), count: 1 });
  else a.count++;
  if (attempts.size > 5000) attempts.clear();
}

export function loginSucceeded(ip) {
  attempts.delete(ip);
}
