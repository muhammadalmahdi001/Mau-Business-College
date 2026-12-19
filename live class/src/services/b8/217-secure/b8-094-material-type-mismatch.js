// B8-094: stored class files whose real content does not match their extension (checked on the saved bytes, not the upload request).
import fs from 'node:fs';
import { rpt } from '../../../lib/b8.js';
const MAGIC = {
  pdf: b => b.subarray(0, 4).toString('latin1') === '%PDF',
  png: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  jpg: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  jpeg: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: b => /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1')),
  webp: b =>
    b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  docx: b => b[0] === 0x50 && b[1] === 0x4b,
  xlsx: b => b[0] === 0x50 && b[1] === 0x4b,
  pptx: b => b[0] === 0x50 && b[1] === 0x4b,
  zip: b => b[0] === 0x50 && b[1] === 0x4b,
};
export const check = (ext, buf) =>
  MAGIC[String(ext).toLowerCase()]
    ? MAGIC[String(ext).toLowerCase()](buf)
      ? 'ok'
      : 'mismatch'
    : 'unchecked';
export default rpt({
  id: 'material-type-mismatch',
  code: 'B8-094',
  group: 'secure8',
  order: 1610,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/material-types',
  name: 'Material type mismatch: saved files whose bytes do not match their extension',
  summary:
    'Reads each published file’s saved bytes and checks the leading signature against its extension (pdf, png, jpg, gif, webp, and ZIP-based docx/xlsx/pptx). A mismatch means the file was altered on disk or the upload check was bypassed. Missing files are listed separately as “missing”. Extensions with no known signature are counted as unchecked.',
  cols: [
    { key: 'title', label: 'File' },
    { key: 'ext', label: 'Extension' },
    { key: 'version', label: 'Version' },
    { key: 'result', label: 'Result' },
  ],
  run(ctx) {
    const rows = [];
    let unchecked = 0,
      ok = 0;
    for (const m of ctx.db.t('materials').where(m => m.status !== 'removed' && (m.versions || []).length))
      for (const v of m.versions) {
        let res;
        try {
          res = check(v.ext, fs.readFileSync(ctx.matDir(m.id, v.v)));
        } catch {
          res = 'missing';
        }
        if (res === 'ok') ok++;
        else if (res === 'unchecked') unchecked++;
        else rows.push({ materialId: m.id, title: m.title, ext: v.ext, version: v.v, result: res });
      }
    return {
      rows,
      ok,
      unchecked,
      summary: `${rows.length} problem file(s), ${ok} ok, ${unchecked} unchecked.`,
    };
  },
});
