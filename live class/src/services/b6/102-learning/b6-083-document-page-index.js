// B6-083: counts the pages of an uploaded PDF or the slides of a PowerPoint by reading the file structure, so shared-page controls can stay within range.
import fs from 'node:fs';
import { svc, get, kv, F } from '../../../lib/b6.js';
export const countPages = (buf, ext) => {
  if (ext === 'pdf') {
    const t = buf.toString('latin1');
    const cnt = [...t.matchAll(/\/Type\s*\/Page(?![s\w])/g)].length;
    const n = [...t.matchAll(/\/Count\s+(\d+)/g)].map(m => +m[1]);
    return { kind: 'pdf', pages: Math.max(cnt, n.length ? Math.max(...n) : 0) || null };
  }
  if (['pptx', 'docx'].includes(ext)) {
    const eocd = buf.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
    if (eocd < 0) return { kind: ext, pages: null };
    const n = buf.readUInt16LE(eocd + 10);
    let off = buf.readUInt32LE(eocd + 16),
      slides = 0;
    for (let i = 0; i < n && off + 46 < buf.length; i++) {
      if (buf.readUInt32LE(off) !== 0x02014b50) break;
      const nl = buf.readUInt16LE(off + 28),
        xl = buf.readUInt16LE(off + 30),
        cl = buf.readUInt16LE(off + 32);
      const name = buf.toString('latin1', off + 46, off + 46 + nl);
      if (ext === 'pptx' && /^ppt\/slides\/slide\d+\.xml$/.test(name)) slides++;
      off += 46 + nl + xl + cl;
    }
    return { kind: ext, pages: ext === 'pptx' ? slides : null };
  }
  return { kind: ext, pages: null };
};
export default svc({
  id: 'document-page-index',
  code: 'B6-083',
  group: 'learn6',
  order: 742,
  scope: 'session',
  who: ['staff'],
  name: 'Document page index: page and slide counts for uploaded PDF and PowerPoint files',
  closes: {
    'LC-154': ['P', 'Page counts known on the server; the viewer itself is not built'],
    'LC-157': ['P', 'Page counts known on the server so shared-page controls can be clamped'],
  },
  st: 'P',
  limit:
    'Counts pages from the file structure. A PDF viewer and slide renderer for the classroom are not part of this build, so synchronised page turning still needs a browser viewer.',
  summary:
    'For a stored material: PDFs are counted by their page objects and page-tree counts (largest wins); PowerPoint files by the slide parts in their zip directory. Word files report no page count (pagination depends on layout).',
  actions: [
    get('Count pages', '/api/v1/sessions/:sid/b6/materials/:mid/pages', kv(), {
      fields: [F.text('mid', 'Material id', { optional: false })],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b6/materials/:mid/pages', { need: 'staff' }, r => {
      const m = ctx.db.t('materials').get(r.params.mid);
      if (!m || m.sessionId !== r.session.id) throw new ctx.HttpError(404, 'material_not_found');
      const v = m.versions.find(x => x.v === m.currentVersion);
      const f = v && ctx.matDir(m.id, v.v);
      if (!v || v.disposed || !fs.existsSync(f)) throw new ctx.HttpError(404, 'file_not_available');
      const ext = String(v.name || m.title)
        .split('.')
        .pop()
        .toLowerCase();
      return { material: m.title, version: v.v, ...countPages(fs.readFileSync(f), ext) };
    });
  },
});
