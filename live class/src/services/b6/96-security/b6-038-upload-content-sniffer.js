// B6-038: checks every uploaded class file against its extension: file signature must match, no executable or script inside, no hidden second format, and zip-based files must not expand absurdly.
import zlib from 'node:zlib';
import { svc, get, tbl } from '../../../lib/b6.js';
const SIG = {
  pdf: [[0, '%PDF-']],
  png: [[0, '\x89PNG']],
  jpg: [[0, '\xff\xd8\xff']],
  jpeg: [[0, '\xff\xd8\xff']],
  gif: [[0, 'GIF8']],
  zip: [[0, 'PK\x03\x04']],
  docx: [[0, 'PK\x03\x04']],
  pptx: [[0, 'PK\x03\x04']],
  xlsx: [[0, 'PK\x03\x04']],
  mp4: [[4, 'ftyp']],
  webm: [[0, '\x1a\x45\xdf\xa3']],
  mp3: [
    [0, 'ID3'],
    [0, '\xff\xfb'],
  ],
};
const BAD = [
  ['Windows executable', 'MZ', 0],
  ['ELF executable', '\x7fELF', 0],
  ['shell script', '#!', 0],
];
export const sniff = (buf, ext) => {
  const f = [];
  ext = String(ext || '')
    .toLowerCase()
    .replace('.', '');
  const head = buf.subarray(0, 16).toString('latin1');
  const sig = SIG[ext];
  if (sig && !sig.some(([o, s]) => buf.subarray(o, o + s.length).toString('latin1') === s))
    f.push('signature_does_not_match_extension');
  for (const [n, s, o] of BAD)
    if (head.startsWith(s, o) && !(sig && sig.some(([so, ss]) => ss === s)))
      f.push('looks_like_' + n.replace(/ /g, '_'));
  if (
    ext === 'pdf' &&
    /\/(JavaScript|JS|Launch|EmbeddedFile)\b/.test(
      buf.subarray(0, Math.min(buf.length, 2e6)).toString('latin1'),
    )
  )
    f.push('pdf_contains_active_content');
  if (
    ['png', 'jpg', 'jpeg', 'gif'].includes(ext) &&
    /<script|<\?php/i.test(buf.subarray(0, Math.min(buf.length, 1e6)).toString('latin1'))
  )
    f.push('image_contains_script_text');
  if (['docx', 'pptx', 'xlsx', 'zip'].includes(ext) && buf.length > 22) {
    const eocd = buf.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (eocd < 0) f.push('zip_directory_missing');
    else {
      const n = buf.readUInt16LE(eocd + 10);
      let off = buf.readUInt32LE(eocd + 16),
        total = 0;
      for (let i = 0; i < n && off + 46 < buf.length; i++) {
        if (buf.readUInt32LE(off) !== 0x02014b50) break;
        total += buf.readUInt32LE(off + 24);
        off += 46 + buf.readUInt16LE(off + 28) + buf.readUInt16LE(off + 30) + buf.readUInt16LE(off + 32);
      }
      if (total > 200 * buf.length && total > 50e6) f.push('zip_expansion_ratio_suspicious');
      if (n > 5000) f.push('zip_too_many_entries');
    }
  }
  return f;
};
export default svc({
  id: 'upload-content-sniffer',
  code: 'B6-038',
  group: 'security6',
  order: 657,
  who: ['trainer', 'admin'],
  name: 'Upload content sniffer: signature, active content and zip-bomb checks on every class file',
  closes: {
    'LC-326': [
      'P',
      'Signature, active-content and archive checks before an upload is stored; no antivirus engine',
    ],
    'LC-603': ['P', 'Upload checks run on every upload and are listed here'],
  },
  st: 'P',
  limit:
    'These are structural checks. They do not detect malware inside an otherwise valid file; B6-039 connects a real antivirus engine when one is available.',
  summary:
    'Runs before the material is stored: file signature must match the extension, executables and scripts are refused, PDFs with JavaScript or launch actions are refused, and zip-based files whose directory claims huge expansion are refused. Refusals are listed.',
  actions: [
    get(
      'Recent refusals',
      '/api/v1/b6/security/upload-refusals',
      tbl('rows', 'ts|When|time', 'file|File', 'why|Why'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const L = () => ctx.db.t('b6_upload_refusals');
    ctx.sniffUpload = sniff;
    ctx.hooks.around.push(async (r, rt, next) => {
      if (r.method === 'POST' && /\/materials(\/:mid\/versions)?$/.test(rt.p) && Buffer.isBuffer(r.raw)) {
        const name = decodeURIComponent(String(r.headers['x-file-name'] || ''));
        const ext = name.split('.').pop();
        const f = sniff(r.raw, ext);
        if (f.length) {
          L().insert({ ts: Date.now(), userId: r.user.id, file: name.slice(0, 80), why: f.join(', ') });
          ctx.log.audit(r, 'b6.upload.refused', { name: name.slice(0, 80), why: f });
          throw new ctx.HttpError(422, 'upload_content_refused', { why: f });
        }
      }
      return next();
    });
    ctx.route(
      'GET',
      '/api/v1/b6/security/upload-refusals',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => ({
        rows: L()
          .all()
          .filter(x => r.user.role === 'admin' || x.userId === r.user.id)
          .slice(-100)
          .reverse(),
      }),
    );
  },
});
