// B7-093: finds PDF materials that are only pictures of pages (no text), which screen readers and search cannot use.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { svc, get, tbl } from '../../../lib/b7.js';
export const analysePdf = buf => {
  const s = buf.toString('latin1');
  const pages = (s.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  let textOps = 0,
    images = (s.match(/\/Subtype\s*\/Image/g) || []).length;
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(s))) {
    const start = m.index + m[0].length;
    const end = s.indexOf('endstream', start);
    if (end < 0) break;
    let chunk = buf.subarray(start, end);
    const dict = s.slice(Math.max(0, m.index - 300), m.index);
    let txt = null;
    if (/FlateDecode/.test(dict)) {
      try {
        txt = zlib.inflateSync(chunk).toString('latin1');
      } catch {
        try {
          txt = zlib.inflateSync(chunk.subarray(0, chunk.length - 1)).toString('latin1');
        } catch {}
      }
    } else if (!/\/Subtype\s*\/Image|DCTDecode|JPXDecode/.test(dict)) txt = chunk.toString('latin1');
    if (txt && /\bBT\b[\s\S]*?\b(Tj|TJ|'|")\b/.test(txt)) textOps++;
    re.lastIndex = end;
  }
  const verdict = !pages
    ? 'not a readable PDF'
    : textOps === 0
      ? images
        ? 'scanned: pictures only, no text layer'
        : 'no text found'
      : 'has a text layer';
  return { pages, imageObjects: images, textStreams: textOps, verdict };
};
export default svc({
  id: 'pdf-text-layer-detector',
  code: 'B7-093',
  group: 'record7',
  order: 964,
  scope: 'session',
  who: ['teaching'],
  name: 'PDF text-layer detector: scanned PDFs with no real text found among a class’s materials',
  summary:
    'Each published PDF material of the class is opened (latest version), its content streams are inflated and searched for text-drawing operators. Reports pages, image objects and a verdict: has a text layer, scanned (pictures only), no text found, or not readable. A scanned PDF cannot be read by a screen reader or searched, so a text version should be requested.',
  actions: [
    get(
      'Check PDFs',
      '/api/v1/sessions/:sid/b7/pdf-check',
      tbl('rows', 'title|Material', 'pages|Pages', 'imageObjects|Images', 'verdict|Verdict'),
      { auto: true, who: ['teaching'] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/pdf-check', { need: 'teaching' }, r => {
      const rows = [];
      for (const m of ctx.db
        .t('materials')
        .where(m => m.sessionId === r.session.id && /\.pdf$/i.test(m.title) && m.status !== 'withdrawn')) {
        const f = ctx.matDir(m.id, m.currentVersion);
        if (!fs.existsSync(f)) continue;
        try {
          rows.push({ title: m.title, ...analysePdf(fs.readFileSync(f)) });
        } catch {
          rows.push({ title: m.title, pages: 0, imageObjects: 0, verdict: 'could not be analysed' });
        }
      }
      return { rows };
    });
  },
});
