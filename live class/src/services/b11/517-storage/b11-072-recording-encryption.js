// B11-072: recordings are encrypted at rest in 64 KiB authenticated chunks, so replay can still seek (HTTP Range) without decrypting the whole file (LC-380).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { multi, sget, act } from '../../../lib/b11.js';
export const CHUNK = 65536,
  TAG = 16,
  MAGIC = Buffer.from('MLC1'),
  HEADER = 4 + 12;
const nonce = (base, i) => {
  const n = Buffer.from(base);
  n.writeUInt32BE((n.readUInt32BE(8) ^ (i >>> 0)) >>> 0, 8);
  n.writeUInt32BE((n.readUInt32BE(4) ^ Math.floor(i / 2 ** 32)) >>> 0, 4);
  return n;
};
export function encryptFile(src, dest, key, aad) {
  const base = crypto.randomBytes(12);
  const inFd = fs.openSync(src, 'r'),
    out = fs.openSync(dest, 'w', 0o600);
  const hashC = crypto.createHash('sha256'),
    hashP = crypto.createHash('sha256');
  const head = Buffer.concat([MAGIC, base]);
  fs.writeSync(out, head);
  hashC.update(head);
  const buf = Buffer.alloc(CHUNK);
  let i = 0,
    plain = 0,
    n;
  while ((n = fs.readSync(inFd, buf, 0, CHUNK, null)) > 0) {
    const piece = buf.subarray(0, n);
    hashP.update(piece);
    const c = crypto.createCipheriv('aes-256-gcm', key, nonce(base, i));
    c.setAAD(Buffer.from(aad + ':' + i));
    const ct = Buffer.concat([c.update(piece), c.final(), c.getAuthTag()]);
    fs.writeSync(out, ct);
    hashC.update(ct);
    plain += n;
    i++;
  }
  fs.fsyncSync(out);
  fs.closeSync(inFd);
  fs.closeSync(out);
  return { plainSize: plain, plainSha256: hashP.digest('hex'), cipherSha256: hashC.digest('hex'), chunks: i };
}
export function decryptRange(file, key, aad, start, end, plainSize) {
  async function* gen() {
    const fd = fs.openSync(file, 'r');
    try {
      const head = Buffer.alloc(HEADER);
      fs.readSync(fd, head, 0, HEADER, 0);
      if (!head.subarray(0, 4).equals(MAGIC)) throw new Error('not_an_encrypted_recording');
      const base = head.subarray(4);
      const first = Math.floor(start / CHUNK),
        last = Math.floor(end / CHUNK);
      for (let i = first; i <= last; i++) {
        const plainLen = Math.min(CHUNK, plainSize - i * CHUNK);
        const ct = Buffer.alloc(plainLen + TAG);
        fs.readSync(fd, ct, 0, ct.length, HEADER + i * (CHUNK + TAG));
        const d = crypto.createDecipheriv('aes-256-gcm', key, nonce(base, i));
        d.setAAD(Buffer.from(aad + ':' + i));
        d.setAuthTag(ct.subarray(plainLen));
        const pt = Buffer.concat([d.update(ct.subarray(0, plainLen)), d.final()]);
        const from = i === first ? start - i * CHUNK : 0,
          to = i === last ? end - i * CHUNK + 1 : plainLen;
        yield pt.subarray(from, to);
      }
    } finally {
      fs.closeSync(fd);
    }
  }
  return Readable.from(gen());
}
export default multi({
  id: 'recording-encryption',
  code: 'B11-072',
  group: 'storage11',
  order: 4172,
  who: ['admin'],
  st: 'B',
  limit:
    'The JSON store (people, classes, attendance) is still a plaintext file; protect it with disk encryption (LUKS/BitLocker) or the encrypted backup. Key custody is the key envelope service (B11-071).',
  closes: {
    'LC-380': [
      'P',
      'Finished recordings are encrypted at rest in seekable 64 KiB AES-256-GCM chunks with the key wrapped by the master key, and replay (including seeking) decrypts on the fly; recordings still being written and the JSON store stay plaintext',
    ],
  },
  name: 'Recording encryption at rest with seekable chunks',
  summary:
    'A finished recording is rewritten as 64 KiB AES-256-GCM chunks, each authenticated with its position so chunks cannot be swapped or dropped. The data key is wrapped by the master key (passphrase or KMS). Replay and seeking work as before because only the chunks needed for the requested bytes are decrypted. Plaintext is deleted only after the encrypted copy has been decrypted and its hash compared with the original.',
  actions: [
    sget(
      'Encryption status',
      '/api/v1/b11/recordings/encryption',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'encrypt',
      'Encrypt a recording',
      'POST',
      '/api/v1/b11/recordings/:rid/encrypt',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Encrypt this recording and delete the plaintext copy?' },
    ),
  ],
  routes(ctx) {
    const keys = () => ctx.b11?.keys;
    const local = async aad => {
      const master = crypto.scryptSync(
        process.env.LC_ARCHIVE_KEY || ctx.cfg.secrets.tokenSecret,
        'lc-recenc',
        32,
      );
      const dek = crypto.randomBytes(32);
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', master, iv);
      c.setAAD(Buffer.from(aad));
      const ct = Buffer.concat([c.update(dek), c.final()]);
      return { key: dek, wrapped: 'own:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64') };
    };
    const unwrapOwn = (w, aad) => {
      const b = Buffer.from(w.slice(4), 'base64');
      const master = crypto.scryptSync(
        process.env.LC_ARCHIVE_KEY || ctx.cfg.secrets.tokenSecret,
        'lc-recenc',
        32,
      );
      const d = crypto.createDecipheriv('aes-256-gcm', master, b.subarray(0, 12));
      d.setAAD(Buffer.from(aad));
      d.setAuthTag(b.subarray(12, 28));
      return Buffer.concat([d.update(b.subarray(28)), d.final()]);
    };
    const newKey = async aad => {
      try {
        if (keys() && keys().provider() !== 'none') return await keys().newDataKey(aad);
      } catch (e) {
        ctx.log.error('kms_key_failed', { msg: e.message });
        throw e;
      }
      return local(aad);
    };
    const getKey = async (w, aad) => (w.startsWith('own:') ? unwrapOwn(w, aad) : keys().unwrap(w, aad));
    const cache = new Map();
    const encrypt = async rec => {
      if (rec.enc) throw new ctx.HttpError(409, 'already_encrypted');
      if (rec.state !== 'complete' || !rec.file || !fs.existsSync(rec.file))
        throw new ctx.HttpError(409, 'recording_not_encryptable');
      const aad = 'rec:' + rec.id;
      const { key, wrapped } = await newKey(aad);
      const dest = rec.file + '.enc';
      const meta = encryptFile(rec.file, dest, key, aad);
      if (rec.sha256 && meta.plainSha256 !== rec.sha256) {
        fs.unlinkSync(dest);
        throw new ctx.HttpError(409, 'recording_hash_mismatch_refusing_to_encrypt');
      }
      let h = crypto.createHash('sha256');
      for await (const c of decryptRange(dest, key, aad, 0, meta.plainSize - 1, meta.plainSize)) h.update(c);
      if (h.digest('hex') !== meta.plainSha256) {
        fs.unlinkSync(dest);
        throw new ctx.HttpError(500, 'verification_failed');
      }
      const plainPath = rec.file;
      ctx.db.t('recordings').update(rec.id, {
        enc: {
          file: dest,
          wrapped,
          plainSize: meta.plainSize,
          plainSha256: meta.plainSha256,
          cipherSha256: meta.cipherSha256,
          chunks: meta.chunks,
          at: Date.now(),
          plainPath,
        },
      });
      try {
        fs.chmodSync(plainPath, 0o600);
      } catch {}
      fs.unlinkSync(plainPath);
      cache.set(rec.id, key);
      return meta;
    };
    ctx.b11 = ctx.b11 || {};
    ctx.b11.recEnc = {
      encrypt,
      stream: (rec, start, end) => {
        const aad = 'rec:' + rec.id;
        const gen = async function* () {
          let key = cache.get(rec.id);
          if (!key) {
            key = await getKey(rec.enc.wrapped, aad);
            cache.set(rec.id, key);
          }
          yield* decryptRange(rec.enc.file, key, aad, start, end, rec.enc.plainSize);
        };
        return Readable.from(gen());
      },
    };
    if (process.env.LC_ENCRYPT_RECORDINGS === '1')
      ctx.kit.every(
        'b11-rec-encrypt',
        300000,
        async () => {
          let n = 0;
          for (const rec of ctx.db
            .t('recordings')
            .where(
              x =>
                x.state === 'complete' &&
                !x.enc &&
                x.file &&
                fs.existsSync(x.file) &&
                Date.now() - (x.finishedAt || 0) > 600000,
            )
            .slice(0, 3)) {
            try {
              await encrypt(rec);
              n++;
            } catch (e) {
              ctx.log.error('rec_encrypt_failed', { id: rec.id, msg: e.message });
            }
          }
          return { encrypted: n };
        },
        { title: 'Recording encryption' },
      );
    ctx.route('GET', '/api/v1/b11/recordings/encryption', { need: 'admin' }, () => {
      const all = ctx.db.t('recordings').where(x => x.state === 'complete');
      return {
        result: {
          complete: all.length,
          encrypted: all.filter(x => x.enc).length,
          plaintext: all.filter(x => !x.enc).length,
          keyProvider: keys()?.provider() || 'none',
          autoEncrypt: process.env.LC_ENCRYPT_RECORDINGS === '1',
        },
      };
    });
    ctx.route('POST', '/api/v1/b11/recordings/:rid/encrypt', { need: 'admin' }, async r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec) throw new ctx.HttpError(404, 'recording_not_found');
      const meta = await encrypt(rec);
      ctx.log.audit(r, 'recording.encrypted', { id: rec.id, chunks: meta.chunks }, rec.id);
      return { result: { chunks: meta.chunks, plainSize: meta.plainSize } };
    });
  },
});
