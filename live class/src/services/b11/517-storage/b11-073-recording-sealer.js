// B11-073: a finished recording is sealed: read-only, then the operating system's immutable flag, and an object-lock retention request for the copy in object storage (LC-271).
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { multi, sget, act } from '../../../lib/b11.js';
import { sigv4 } from '../../../lib/b10-net.js';
import crypto from 'node:crypto';
export const retentionXml = (mode, untilIso) =>
  `<?xml version="1.0" encoding="UTF-8"?><Retention xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Mode>${mode}</Mode><RetainUntilDate>${untilIso}</RetainUntilDate></Retention>`;
export function sealFile(file, { chattr = 'chattr', lsattr = 'lsattr' } = {}) {
  const out = { file, readOnly: false, immutable: false, note: null };
  fs.chmodSync(file, 0o444);
  out.readOnly = (fs.statSync(file).mode & 0o222) === 0;
  const r = spawnSync(chattr, ['+i', file]);
  if (r.error) out.note = 'chattr not available';
  else if (r.status !== 0) out.note = 'chattr refused (needs root or CAP_LINUX_IMMUTABLE)';
  const l = spawnSync(lsattr, ['-d', file], { encoding: 'utf8' });
  out.immutable = !l.error && l.status === 0 && /^[^ ]*i[^ ]* /.test(l.stdout || '');
  return out;
}
export default multi({
  id: 'recording-sealer',
  code: 'B11-073',
  group: 'storage11',
  order: 4173,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS ROOT AND/OR AN OBJECT-LOCK BUCKET: run as a user allowed to use chattr +i (or grant CAP_LINUX_IMMUTABLE), seal a test recording, then try to delete it as the application account (must fail). For object storage create the bucket with Object Lock enabled and press “Seal in storage”.',
  closes: {
    'LC-271': [
      'K',
      'Finalised recordings can be sealed with the read-only mode, the operating-system immutable flag (verified by lsattr) and an object-lock retention request in object storage; read-only is tested, the immutable flag and object lock need root and a real bucket',
    ],
  },
  name: 'Recording sealer: read-only, immutable flag and object-lock retention',
  summary:
    'After a recording is finalised, seal it: remove write permission, set the immutable attribute and check with lsattr that it took effect, and (for the copy in object storage) ask the store to lock the object until the retention date. Without the privileges the result says exactly which step could not be done.',
  actions: [
    act(
      'seal',
      'Seal a recording',
      'POST',
      '/api/v1/b11/recordings/:rid/seal',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        confirm: 'Seal this recording? It cannot be changed or deleted until the lock is removed.',
      },
    ),
    act(
      'lock',
      'Seal in storage',
      'POST',
      '/api/v1/b11/recordings/:rid/object-lock',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [{ name: 'days', label: 'Retention days' }] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/b11/recordings/:rid/seal', { need: 'admin' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      const f = rec?.enc?.file || rec?.file;
      if (!rec || rec.state !== 'complete' || !f || !fs.existsSync(f))
        throw new ctx.HttpError(404, 'recording_not_sealable');
      const out = sealFile(f);
      ctx.db.t('recordings').update(rec.id, { sealed: { ...out, at: Date.now() } });
      ctx.log.audit(
        r,
        'recording.sealed',
        { id: rec.id, readOnly: out.readOnly, immutable: out.immutable },
        rec.id,
      );
      return { result: out };
    });
    ctx.route('POST', '/api/v1/b11/recordings/:rid/object-lock', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, { days: 'int:1..3650', mode: 'enum:GOVERNANCE|COMPLIANCE?' });
      const rec = ctx.db.t('recordings').get(r.params.rid);
      const key = rec?.objectKey;
      const ep = process.env.LC_S3_ENDPOINT,
        bucket = process.env.LC_S3_BUCKET;
      if (!key || !ep || !bucket) throw new ctx.HttpError(409, 'not_in_object_storage');
      const body = retentionXml(
        b.mode || 'GOVERNANCE',
        new Date(Date.now() + b.days * 86400000).toISOString(),
      );
      const url = `${ep.replace(/\/$/, '')}/${bucket}/${encodeURIComponent(key)}?retention`;
      const { headers } = sigv4({
        method: 'PUT',
        url,
        body,
        region: process.env.LC_S3_REGION || 'us-east-1',
        service: 's3',
        accessKey: process.env.LC_S3_ACCESS_KEY,
        secretKey: process.env.LC_S3_SECRET_KEY,
        headers: {
          'content-type': 'application/xml',
          'content-md5': crypto.createHash('md5').update(body).digest('base64'),
        },
      });
      const res = await fetch(url, { method: 'PUT', headers, body, signal: AbortSignal.timeout(15000) });
      ctx.log.audit(r, 'recording.object_lock', { id: rec.id, status: res.status }, rec.id);
      if (!res.ok) throw new ctx.HttpError(502, 'object_lock_refused', { status: res.status });
      return { result: { locked: true, days: b.days } };
    });
  },
});
