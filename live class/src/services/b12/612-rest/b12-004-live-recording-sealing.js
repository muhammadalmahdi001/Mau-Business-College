// B12-004: recordings are encrypted from the first byte: each live chunk is sealed as it arrives, and the finished file is encrypted and its plaintext deleted straight after finalize. Together with B12-003 and B11-072 this closes LC-380.
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget, act } from '../../../lib/b12.js';
import { seal, open, isEncrypted } from '../../../core/atrest.js';
export default multi({
  id: 'live-recording-sealing',
  code: 'B12-004',
  group: 'rest12',
  order: 5004,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-380': [
      'B',
      'Stored recordings, backups and sensitive records are encrypted at rest: the data file and secrets file (B12-003), live recording chunks as they arrive (this service), finished recordings in seekable chunks (B11-072) and backups (earlier batches). Needs LC_AT_REST_KEY; the key lives outside the data folder',
    ],
  },
  name: 'Live recording chunks sealed on arrival',
  summary:
    'While a class is being recorded, each uploaded chunk is encrypted (AES-256-GCM, bound to its recording and position so chunks cannot be swapped) before it touches the disk. When the trainer finalizes the recording, the assembled file is encrypted into seekable chunks, verified against its hash, and the plaintext is deleted. Chunks written before the key was set are sealed by the “Seal existing” button.',
  actions: [
    sget(
      'Sealing status',
      '/api/v1/b12/rest/recordings',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'seal',
      'Seal existing chunks',
      'POST',
      '/api/v1/b12/rest/recordings/seal',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Encrypt every plaintext recording chunk on disk now?' },
    ),
  ],
  routes(ctx) {
    const k = () => ctx.db.keys;
    const aad = (id, n) => `${id}:${n}`;
    const orig = ctx.recChunks;
    if (k().on) {
      ctx.recChunks = {
        ...orig,
        sealed: true,
        write: (id, n, buf) => {
          const d = ctx.recDir(id);
          fs.mkdirSync(d, { recursive: true });
          fs.writeFileSync(path.join(d, n + '.part'), seal(buf, k().current, aad(id, n)), { mode: 0o600 });
        },
        read: (id, n) => {
          const raw = fs.readFileSync(path.join(ctx.recDir(id), n + '.part'));
          return isEncrypted(raw) ? open(raw, k(), aad(id, n)).plain : raw;
        },
      };
    }
    const scan = () => {
      const out = {
        recordings: 0,
        sealedChunks: 0,
        plainChunks: 0,
        plainFinalFiles: 0,
        encryptedFinalFiles: 0,
      };
      for (const rec of ctx.db.t('recordings').all()) {
        const d = ctx.recDir(rec.id);
        if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) continue;
        out.recordings++;
        for (const f of fs.readdirSync(d)) {
          if (f.endsWith('.part')) {
            isEncrypted(fs.readFileSync(path.join(d, f))) ? out.sealedChunks++ : out.plainChunks++;
          } else if (f === 'recording.webm') out.plainFinalFiles++;
          else if (f.endsWith('.enc')) out.encryptedFinalFiles++;
        }
      }
      return out;
    };
    ctx.bus.on('recording.state', ({ recording, state }) => {
      if (state !== 'complete' || !k().on || !ctx.b11?.recEnc) return;
      const rec = ctx.db.t('recordings').get(recording.id);
      if (!rec || rec.enc) return;
      setImmediate(() => {
        ctx.b11.recEnc
          .encrypt(rec)
          .then(() =>
            ctx.audit.append({
              type: 'recording.encrypted_after_finalize',
              sessionId: rec.sessionId,
              targetId: rec.id,
              payload: { automatic: true },
            }),
          )
          .catch(e => ctx.log.error('rec_autoencrypt_failed', { id: rec.id, msg: e.message }));
      });
    });
    ctx.route('GET', '/api/v1/b12/rest/recordings', { need: 'admin' }, () => ({
      result: { liveChunksSealed: !!ctx.recChunks.sealed, keyConfigured: k().on, ...scan() },
    }));
    ctx.route('POST', '/api/v1/b12/rest/recordings/seal', { need: 'admin' }, r => {
      if (!k().on) throw new ctx.HttpError(409, 'at_rest_key_not_configured');
      let n = 0;
      for (const rec of ctx.db.t('recordings').all()) {
        const d = ctx.recDir(rec.id);
        if (!fs.existsSync(d) || !fs.statSync(d).isDirectory()) continue;
        for (const f of fs.readdirSync(d)) {
          if (!f.endsWith('.part')) continue;
          const p = path.join(d, f);
          const raw = fs.readFileSync(p);
          if (isEncrypted(raw)) continue;
          fs.writeFileSync(p + '.sealing', seal(raw, k().current, aad(rec.id, f.replace('.part', ''))), {
            mode: 0o600,
          });
          fs.writeFileSync(p, Buffer.alloc(raw.length));
          fs.renameSync(p + '.sealing', p);
          n++;
        }
      }
      ctx.log.audit(r, 'at_rest.chunks_sealed', { chunks: n });
      return { result: { sealed: n, ...scan() } };
    });
  },
});
