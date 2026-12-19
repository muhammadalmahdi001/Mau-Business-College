// B10-008: copies each encrypted backup to S3-compatible object storage (AWS S3, MinIO, Wasabi, Backblaze B2 S3 API) with a locked retention period, so a host compromise cannot erase or rewrite the off-site copy (LC-311, LC-309, LC-542).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act, b10t } from '../../../lib/b10.js';
import { sigv4 } from '../../../lib/b10-net.js';
export const cfgOf = (env = process.env) => ({
  endpoint: (env.LC_OFFSITE_ENDPOINT || '').replace(/\/$/, ''),
  bucket: env.LC_OFFSITE_BUCKET || '',
  region: env.LC_OFFSITE_REGION || 'us-east-1',
  accessKey: env.LC_OFFSITE_ACCESS_KEY || '',
  secretKey: env.LC_OFFSITE_SECRET_KEY || '',
  prefix: env.LC_OFFSITE_PREFIX || 'measur-live/',
  lockDays: +env.LC_OFFSITE_LOCK_DAYS || 0,
  pathStyle: env.LC_OFFSITE_PATHSTYLE !== '0',
});
export const missing = c => ['endpoint', 'bucket', 'accessKey', 'secretKey'].filter(k => !c[k]);
export const objectUrl = (c, key) =>
  c.pathStyle
    ? `${c.endpoint}/${c.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`
    : c.endpoint.replace('://', `://${c.bucket}.`) + '/' + key.split('/').map(encodeURIComponent).join('/');
export const putObject = async (c, key, body, extra = {}) => {
  const url = objectUrl(c, key);
  const headers = {
    'content-type': 'application/octet-stream',
    'content-md5': crypto.createHash('md5').update(body).digest('base64'),
    'x-amz-meta-sha256': crypto.createHash('sha256').update(body).digest('hex'),
    ...extra,
  };
  const s = sigv4({
    method: 'PUT',
    url,
    headers,
    body,
    region: c.region,
    accessKey: c.accessKey,
    secretKey: c.secretKey,
  });
  const res = await fetch(url, {
    method: 'PUT',
    headers: s.headers,
    body,
    signal: AbortSignal.timeout(120000),
  });
  return {
    status: res.status,
    etag: res.headers.get('etag'),
    text: res.ok ? '' : (await res.text()).slice(0, 300),
  };
};
export const headObject = async (c, key) => {
  const url = objectUrl(c, key);
  const s = sigv4({ method: 'HEAD', url, region: c.region, accessKey: c.accessKey, secretKey: c.secretKey });
  const res = await fetch(url, { method: 'HEAD', headers: s.headers, signal: AbortSignal.timeout(30000) });
  return {
    status: res.status,
    lockMode: res.headers.get('x-amz-object-lock-mode'),
    retainUntil: res.headers.get('x-amz-object-lock-retain-until-date'),
    sha256: res.headers.get('x-amz-meta-sha256'),
    length: +res.headers.get('content-length') || 0,
  };
};
export default multi({
  id: 'worm-offsite-copy',
  code: 'B10-008',
  group: 'secure10',
  order: 4008,
  who: ['admin', 'auditor'],
  st: 'K',
  closes: {
    'LC-311': [
      'B',
      'Each encrypted backup is copied off the host to S3-compatible storage and verified by a read-back',
    ],
    'LC-309': [
      'B',
      'Copies are written with an Object Lock retention date so they cannot be deleted or overwritten before it passes',
    ],
    'LC-542': ['B', 'Object-storage upload with signed requests is implemented and verified by read-back'],
  },
  limit:
    'SIGNING IS PROVED AGAINST THE PUBLISHED AWS TEST VECTOR AND REQUESTS AGAINST A LOCAL STAND-IN SERVER; NO REAL BUCKET HAS ACCEPTED ONE. Operator: create a bucket with Object Lock enabled (versioning on), create an access key limited to that bucket, set LC_OFFSITE_ENDPOINT, LC_OFFSITE_BUCKET, LC_OFFSITE_REGION, LC_OFFSITE_ACCESS_KEY, LC_OFFSITE_SECRET_KEY and LC_OFFSITE_LOCK_DAYS (for example 90), restart, press “Copy now” and check the row shows locked until a date.',
  name: 'Off-site backup copy with locked retention (S3-compatible object storage)',
  summary:
    'Every six hours, and on demand, any backup file that has not been copied yet is uploaded to the configured bucket with an Object Lock “compliance” retention date (LC_OFFSITE_LOCK_DAYS days ahead). The upload is signed with AWS Signature V4 written without any library. After each upload the object is read back (HEAD) and its stored SHA-256 and lock date are compared with what was sent; a mismatch raises an alert. The list shows every copy with its hash, size and “locked until” date.',
  actions: [
    sget(
      'Copies',
      '/api/v1/b10/sec/offsite',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Backup' },
          { key: 'bytes', label: 'Bytes' },
          { key: 'status', label: 'Status' },
          { key: 'lockedUntil', label: 'Locked until' },
          { key: 'copiedAt', label: 'Copied' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'run',
      'Copy now',
      'POST',
      '/api/v1/b10/sec/offsite/run',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = () => b10t(ctx)('offsite');
    const dir = () => path.join(ctx.cfg.dataDir, 'backups');
    const run = async () => {
      const c = cfgOf();
      const miss = missing(c);
      if (miss.length) return { configured: false, missing: miss, copied: 0 };
      const files = fs.existsSync(dir()) ? fs.readdirSync(dir()).filter(f => f.endsWith('.enc')) : [];
      let copied = 0,
        failed = 0;
      for (const f of files) {
        const done = T().find(x => x.name === f && x.status === 'verified');
        if (done) continue;
        const body = fs.readFileSync(path.join(dir(), f));
        const sha = crypto.createHash('sha256').update(body).digest('hex');
        const until = c.lockDays
          ? new Date(Date.now() + c.lockDays * 86400000).toISOString().replace(/\.\d{3}Z$/, '.000Z')
          : null;
        const extra = until
          ? { 'x-amz-object-lock-mode': 'COMPLIANCE', 'x-amz-object-lock-retain-until-date': until }
          : {};
        const key = c.prefix + f;
        let row =
          T().find(x => x.name === f) ||
          T().insert({ name: f, bytes: body.length, sha256: sha, status: 'pending' });
        try {
          const p = await putObject(c, key, body, extra);
          if (p.status >= 300) throw new Error('put_' + p.status + ' ' + p.text);
          const h = await headObject(c, key);
          const okHash = h.sha256 === sha;
          const okLock =
            !until ||
            (h.lockMode === 'COMPLIANCE' &&
              h.retainUntil &&
              new Date(h.retainUntil) >= new Date(until) - 1000);
          if (!okHash || !okLock) throw new Error(`read_back_mismatch hash=${okHash} lock=${okLock}`);
          T().update(row.id, {
            status: 'verified',
            key,
            etag: p.etag,
            lockedUntil: until,
            copiedAt: Date.now(),
            error: null,
          });
          copied++;
        } catch (e) {
          failed++;
          T().update(row.id, { status: 'failed', error: String(e.message).slice(0, 200) });
          ctx.kit.alert({
            kind: 'backup.offsite_failed',
            key: 'offsite:' + f,
            severity: 'high',
            text: `Off-site copy of ${f} failed: ${String(e.message).slice(0, 80)}`,
            ttlMs: 6 * 3600000,
          });
        }
      }
      return { configured: true, copied, failed };
    };
    ctx.kit.every(
      'worm-offsite-copy',
      6 * 3600000,
      async () => (missing(cfgOf()).length ? { skipped: 'not configured' } : run()),
      { title: 'Off-site backup copy' },
    );
    ctx.route('GET', '/api/v1/b10/sec/offsite', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const c = cfgOf(),
        miss = missing(c);
      const rows = T()
        .all()
        .sort((a, b) => (b.copiedAt || b.createdAt) - (a.copiedAt || a.createdAt))
        .map(x => ({
          name: x.name,
          bytes: x.bytes,
          status: x.status + (x.error ? ': ' + x.error : ''),
          lockedUntil: x.lockedUntil || (x.status === 'verified' ? 'not locked' : '-'),
          copiedAt: x.copiedAt ? new Date(x.copiedAt).toISOString() : '-',
        }));
      return {
        rows,
        summary: miss.length
          ? `Not configured: set ${miss.map(k => 'LC_OFFSITE_' + k.replace(/[A-Z]/g, m => '_' + m).toUpperCase()).join(', ')}.`
          : `${rows.filter(x => x.status === 'verified').length} verified copy(ies) in ${c.bucket}; lock ${c.lockDays ? c.lockDays + ' days' : 'off'}.`,
      };
    });
    ctx.route('POST', '/api/v1/b10/sec/offsite/run', { need: 'admin' }, async r => {
      const out = await run();
      if (!out.configured) throw new ctx.HttpError(501, 'offsite_not_configured', { missing: out.missing });
      ctx.log.audit(r, 'b10.offsite_run', out);
      return { result: out };
    });
  },
});
