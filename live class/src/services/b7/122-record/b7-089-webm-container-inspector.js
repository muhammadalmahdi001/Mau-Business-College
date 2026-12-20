// B7-089: reads the real structure of a finished recording (WebM/EBML): duration, tracks, whether it can be seeked, and whether the claimed duration matches.
import fs from 'node:fs';
import { svc, get, kv, round } from '../../../lib/b7.js';
const ID = {
  EBML: 0x1a45dfa3,
  SEGMENT: 0x18538067,
  INFO: 0x1549a966,
  TSCALE: 0x2ad7b1,
  DURATION: 0x4489,
  TRACKS: 0x1654ae6b,
  ENTRY: 0xae,
  TTYPE: 0x83,
  CODEC: 0x86,
  CUES: 0x1c53bb6b,
  CLUSTER: 0x1f43b675,
  DOCTYPE: 0x4282,
};
const readId = (b, p) => {
  const f = b[p];
  if (f === undefined) return null;
  let n = f >= 0x80 ? 1 : f >= 0x40 ? 2 : f >= 0x20 ? 3 : f >= 0x10 ? 4 : 0;
  if (!n) return null;
  let v = 0;
  for (let i = 0; i < n; i++) v = v * 256 + b[p + i];
  return { id: v, len: n };
};
const readSize = (b, p) => {
  const f = b[p];
  if (f === undefined || f === 0) return null;
  let n = 1,
    m = 0x80;
  while (!(f & m)) {
    n++;
    m >>= 1;
  }
  let v = f & (m - 1);
  let unk = v === m - 1;
  for (let i = 1; i < n; i++) {
    v = v * 256 + b[p + i];
    if (b[p + i] !== 0xff) unk = false;
  }
  return { size: unk ? -1 : v, len: n };
};
const num = (b, s, e) => {
  let v = 0;
  for (let i = s; i < e; i++) v = v * 256 + b[i];
  return v;
};
export const inspectWebm = buf => {
  const out = {
    valid: false,
    docType: null,
    durationSec: null,
    timecodeScale: 1000000,
    tracks: [],
    hasCues: false,
    clusters: 0,
    issues: [],
  };
  const walk = (s, e, depth) => {
    let p = s;
    while (p < e) {
      const id = readId(buf, p);
      if (!id) break;
      const sz = readSize(buf, p + id.len);
      if (!sz) break;
      const ds = p + id.len + sz.len;
      const de = sz.size < 0 ? e : Math.min(e, ds + sz.size);
      if (id.id === ID.EBML && depth === 0) {
        out.valid = true;
        walk(ds, de, depth + 1);
      }
      if (id.id === ID.DOCTYPE) out.docType = buf.toString('latin1', ds, de);
      if (id.id === ID.SEGMENT || id.id === ID.INFO || id.id === ID.TRACKS) walk(ds, de, depth + 1);
      else if (id.id === ID.ENTRY) {
        const t = {};
        let q = ds;
        while (q < de) {
          const i2 = readId(buf, q),
            s2 = i2 && readSize(buf, q + i2.len);
          if (!i2 || !s2) break;
          const d2 = q + i2.len + s2.len;
          if (i2.id === ID.TTYPE) t.type = { 1: 'video', 2: 'audio' }[num(buf, d2, d2 + s2.size)] || 'other';
          if (i2.id === ID.CODEC) t.codec = buf.toString('latin1', d2, d2 + s2.size);
          q = d2 + s2.size;
        }
        out.tracks.push(t);
      } else if (id.id === ID.TSCALE) out.timecodeScale = num(buf, ds, de);
      else if (id.id === ID.DURATION)
        out.durationSec = de - ds === 8 ? buf.readDoubleBE(ds) : buf.readFloatBE(ds);
      else if (id.id === ID.CUES) out.hasCues = true;
      else if (id.id === ID.CLUSTER) {
        out.clusters++;
        if (sz.size < 0) {
          p = ds;
          continue;
        }
      }
      if (sz.size < 0 && id.id !== ID.SEGMENT && id.id !== ID.CLUSTER) break;
      p = sz.size < 0 ? e : de;
    }
  };
  walk(0, buf.length, 0);
  if (out.durationSec !== null) out.durationSec = (out.durationSec * out.timecodeScale) / 1e9;
  if (!out.valid) out.issues.push('not an EBML file');
  if (out.valid && out.durationSec === null)
    out.issues.push(
      'no duration in the header (typical for browser recordings): players cannot show length or seek reliably',
    );
  if (out.valid && !out.hasCues) out.issues.push('no seek index (Cues) in the scanned part');
  if (out.valid && !out.tracks.some(t => t.type === 'audio')) out.issues.push('no audio track');
  out.seekable = out.hasCues && out.durationSec !== null;
  return out;
};
export default svc({
  id: 'webm-container-inspector',
  code: 'B7-089',
  group: 'record7',
  order: 960,
  scope: 'session',
  who: ['teaching'],
  name: 'Recording container inspector: real duration, tracks and seekability read from the WebM file itself',
  summary:
    'Parses the EBML structure of the finalised recording file: document type, tracks (video/audio with codec), declared duration, whether a seek index exists, cluster count in the scanned part (the first 8 MB). Compares the declared duration with the duration the browser reported at finalisation and lists issues such as “no duration” (common in browser-made files) or “no audio”.',
  actions: [
    get('Inspect', '/api/v1/sessions/:sid/b7/recordings/:rid/inspect', kv('inspection'), {
      who: ['teaching'],
      fields: [{ name: 'rid', label: 'Recording', ref: 'recordings', optional: false }],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/recordings/:rid/inspect', { need: 'teaching' }, r => {
      const rec = ctx.db.t('recordings').get(r.params.rid);
      if (!rec || rec.sessionId !== r.session.id) throw new ctx.HttpError(404, 'recording_not_found');
      if (!rec.file || !fs.existsSync(rec.file)) throw new ctx.HttpError(409, 'recording_file_not_finalised');
      const fd = fs.openSync(rec.file, 'r');
      const size = fs.fstatSync(fd).size;
      const buf = Buffer.alloc(Math.min(size, 8 * 1048576));
      fs.readSync(fd, buf, 0, buf.length, 0);
      fs.closeSync(fd);
      const x = inspectWebm(buf);
      if (
        x.durationSec !== null &&
        rec.durationMs &&
        Math.abs(x.durationSec * 1000 - rec.durationMs) > Math.max(5000, rec.durationMs * 0.05)
      )
        x.issues.push(
          `file duration ${round(x.durationSec, 1)} s differs from the reported ${round(rec.durationMs / 1000, 1)} s`,
        );
      return {
        inspection: {
          ...x,
          fileBytes: size,
          reportedDurationSec: rec.durationMs ? round(rec.durationMs / 1000, 1) : null,
          tracks: x.tracks.map(t => `${t.type}:${t.codec}`).join(', ') || 'none',
          issues: x.issues.join('; ') || 'none',
        },
      };
    });
  },
});
