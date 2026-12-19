// Encryption at rest (B12-003/004, LC-380). AES-256-GCM envelopes for the JSON data file, the secrets file and live recording chunks.
// The key never sits in the data folder: it comes from LC_AT_REST_KEY (64 hex characters, or a pass-phrase of 16+ characters that is stretched with scrypt using the non-secret salt file data/atrest.salt).
// During rotation set LC_AT_REST_KEY to the new key and LC_AT_REST_KEY_PREVIOUS to the old one: reads accept either, every write uses the new key.
// File layout: "LCENC1" | key fingerprint (4 bytes) | iv (12) | tag (16) | ciphertext. The fingerprint is the first 4 bytes of SHA-256(key) and lets a wrong key be named instead of failing as "bad data".
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
export const MAGIC = Buffer.from('LCENC1');
const derive = (secret, dir) => {
  const s = String(secret || '').trim();
  if (!s) return null;
  if (/^[0-9a-fA-F]{64}$/.test(s)) return Buffer.from(s, 'hex');
  if (s.length < 16)
    throw new Error('at_rest_key_too_short: use 64 hex characters or a pass-phrase of 16+ characters');
  const sf = path.join(dir, 'atrest.salt');
  let salt;
  if (fs.existsSync(sf)) salt = fs.readFileSync(sf);
  else {
    fs.mkdirSync(dir, { recursive: true });
    salt = crypto.randomBytes(16);
    fs.writeFileSync(sf, salt);
  }
  return crypto.scryptSync(s, salt, 32);
};
export const fingerprint = key => crypto.createHash('sha256').update(key).digest().subarray(0, 4);
export function keysFor(dir, env = process.env) {
  const cur = derive(env.LC_AT_REST_KEY, dir);
  const prev = derive(env.LC_AT_REST_KEY_PREVIOUS, dir);
  return { current: cur, previous: prev, on: !!cur };
}
export const isEncrypted = buf =>
  Buffer.isBuffer(buf) && buf.length > MAGIC.length + 32 && buf.subarray(0, MAGIC.length).equals(MAGIC);
export function seal(plain, key, aad = '') {
  if (!key) throw new Error('at_rest_key_missing');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([
    c.update(Buffer.isBuffer(plain) ? plain : Buffer.from(String(plain))),
    c.final(),
  ]);
  return Buffer.concat([MAGIC, fingerprint(key), iv, c.getAuthTag(), ct]);
}
export function open(buf, keys, aad = '') {
  if (!isEncrypted(buf)) throw new Error('not_an_encrypted_file');
  const fp = buf.subarray(6, 10),
    iv = buf.subarray(10, 22),
    tag = buf.subarray(22, 38),
    ct = buf.subarray(38);
  const cand = [keys.current, keys.previous].filter(Boolean);
  if (!cand.length)
    throw new Error('at_rest_key_missing: this file is encrypted and LC_AT_REST_KEY is not set');
  const k = cand.find(x => fingerprint(x).equals(fp));
  if (!k)
    throw new Error(
      'at_rest_wrong_key: the file was sealed with a different key than LC_AT_REST_KEY / LC_AT_REST_KEY_PREVIOUS',
    );
  const d = crypto.createDecipheriv('aes-256-gcm', k, iv);
  if (aad) d.setAAD(Buffer.from(aad));
  d.setAuthTag(tag);
  return { plain: Buffer.concat([d.update(ct), d.final()]), usedPrevious: k !== keys.current };
}
// read a data file that may or may not be encrypted (used by the store, the drills and the tools)
export function readMaybeEncrypted(file, dir = path.dirname(file), env = process.env) {
  const buf = fs.readFileSync(file);
  if (!isEncrypted(buf)) return { text: buf.toString('utf8'), encrypted: false };
  const r = open(buf, keysFor(dir, env), path.basename(file));
  return { text: r.plain.toString('utf8'), encrypted: true, usedPrevious: r.usedPrevious };
}
export const readJsonFile = (file, dir) => JSON.parse(readMaybeEncrypted(file, dir).text);
// overwrite a plaintext file with zeros, sync it and remove it (best effort on journalled file systems)
export function shred(file) {
  try {
    const n = fs.statSync(file).size;
    const fd = fs.openSync(file, 'r+');
    fs.writeSync(fd, Buffer.alloc(n));
    fs.fsyncSync(fd);
    fs.closeSync(fd);
  } catch {}
  try {
    fs.unlinkSync(file);
  } catch {}
}
