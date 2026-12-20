// B6-096: signs requests to any S3-compatible object store with AWS Signature V4 (no SDK) and can upload an archived recording or hand out a time-limited download link.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { svc, act, kv, F } from '../../../lib/b6.js';
const h = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const hex = b => crypto.createHash('sha256').update(b).digest('hex');
const enc = s =>
  encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
export const presign = ({
  method = 'GET',
  host,
  path: p,
  region,
  access,
  secret,
  expires = 600,
  now = new Date(),
  service = 's3',
  query = {},
}) => {
  const d = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = d.slice(0, 8);
  const scope = `${day}/${region}/${service}/aws4_request`;
  const q = {
    ...query,
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${access}/${scope}`,
    'X-Amz-Date': d,
    'X-Amz-Expires': String(expires),
    'X-Amz-SignedHeaders': 'host',
  };
  const cq = Object.keys(q)
    .sort()
    .map(k => `${enc(k)}=${enc(q[k])}`)
    .join('&');
  const canonical = [
    method,
    p.split('/').map(enc).join('/').replace(/%2F/g, '/'),
    cq,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');
  const sts = ['AWS4-HMAC-SHA256', d, scope, hex(canonical)].join('\n');
  const key = h(h(h(h('AWS4' + secret, day), region), service), 'aws4_request');
  const sig = crypto.createHmac('sha256', key).update(sts).digest('hex');
  return { url: `https://${host}${p}?${cq}&X-Amz-Signature=${sig}`, signature: sig, canonical };
};
export default svc({
  id: 'object-storage-sigv4',
  code: 'B6-096',
  group: 'data6',
  order: 763,
  who: ['admin'],
  st: 'K',
  name: 'S3-compatible object storage: signed upload and download links (SigV4)',
  closes: {
    'LC-542': ['P', 'Object-storage signing and upload implemented; not run against a real bucket'],
    'LC-272': ['P', 'Archived recordings can be pushed to object storage'],
  },
  limit:
    'TEST AGAINST A BUCKET: set LC_S3_ENDPOINT (host), LC_S3_BUCKET, LC_S3_REGION, LC_S3_ACCESS, LC_S3_SECRET, upload an archived recording and download it again with the signed link. The signer matches the published AWS presigned-URL example (unit tested); the PUT upload path is untested.',
  summary:
    'Presign gives a GET link valid for up to 7 days for an object key; Upload pushes an archived recording (from B6-016) with a signed PUT. Credentials come from the environment and are never returned.',
  actions: [
    act('presign', 'Make download link', 'POST', '/api/v1/b6/storage/presign', kv(), {
      fields: [F.text('key', 'Object key', { optional: false }), F.num('minutes', 'Valid for (minutes)', 10)],
    }),
    act('upload', 'Upload archived recording', 'POST', '/api/v1/b6/storage/upload', kv(), {
      fields: [F.text('recordingId', 'Recording id (archived)', { optional: false })],
    }),
  ],
  init(ctx) {
    const e = () => ({
      host: process.env.LC_S3_ENDPOINT,
      bucket: process.env.LC_S3_BUCKET,
      region: process.env.LC_S3_REGION || 'us-east-1',
      access: process.env.LC_S3_ACCESS,
      secret: process.env.LC_S3_SECRET,
    });
    const need = () => {
      const c = e();
      if (!c.host || !c.bucket || !c.access || !c.secret) throw new ctx.HttpError(503, 's3_not_configured');
      return c;
    };
    ctx.route('POST', '/api/v1/b6/storage/presign', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { key: 'str:1..300', minutes: 'int:1..10080?' });
      const c = need();
      const p = presign({
        host: c.host,
        path: `/${c.bucket}/${b.key}`,
        region: c.region,
        access: c.access,
        secret: c.secret,
        expires: (b.minutes || 10) * 60,
      });
      ctx.log.audit(r, 'b6.s3.presigned', { key: b.key, minutes: b.minutes || 10 });
      return { url: p.url };
    });
    ctx.route('POST', '/api/v1/b6/storage/upload', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, { recordingId: 'str:1..64' });
      const c = need();
      const rec = ctx.db.t('recordings').get(b.recordingId);
      if (!rec?.archived) throw new ctx.HttpError(409, 'archive_first');
      const key = `recordings/${rec.id}.enc`;
      const p = presign({
        method: 'PUT',
        host: c.host,
        path: `/${c.bucket}/${key}`,
        region: c.region,
        access: c.access,
        secret: c.secret,
        expires: 300,
      });
      const res = await fetch(p.url, {
        method: 'PUT',
        body: fs.readFileSync(rec.archived.file),
        signal: AbortSignal.timeout(120000),
      });
      if (!res.ok) throw new ctx.HttpError(502, 's3_upload_failed', { status: res.status });
      ctx.db
        .t('recordings')
        .update(rec.id, { archived: { ...rec.archived, objectKey: key, uploadedAt: Date.now() } });
      ctx.log.audit(r, 'b6.s3.uploaded', { key, sha256: rec.archived.archiveSha256 }, rec.id);
      return { key };
    });
  },
});
