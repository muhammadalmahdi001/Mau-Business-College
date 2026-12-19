// B10-022: converts an uploaded slide deck or document (PowerPoint, OpenDocument, Word, Keynote-export) into a PDF material that can be presented and synchronised page by page (LC-154).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { multi, act } from '../../../lib/b10.js';
export const OFFICE = ['pptx', 'ppt', 'odp', 'docx', 'doc', 'odt', 'rtf'];
const sh = (cmd, args, ms) =>
  new Promise((ok, no) =>
    execFile(cmd, args, { timeout: ms, maxBuffer: 1 << 20 }, (e, so, se) =>
      e ? no(new Error((se || e.message).slice(0, 200))) : ok(so),
    ),
  );
let chain = Promise.resolve();
export const queued = fn => {
  const r = chain.then(fn, fn);
  chain = r.catch(() => {});
  return r;
};
export const pageCount = async f => {
  const o = await sh('pdfinfo', [f], 20000);
  return +/Pages:\s+(\d+)/.exec(o)?.[1] || 0;
};
export const toPdf = (src, ext, ms = 180000) =>
  queued(async () => {
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-soffice-'));
    try {
      const inp = path.join(work, 'in.' + ext);
      fs.copyFileSync(src, inp);
      await sh(
        process.env.LC_SOFFICE || 'soffice',
        [
          '--headless',
          '--norestore',
          '-env:UserInstallation=file://' + path.join(work, 'profile'),
          '--convert-to',
          'pdf',
          '--outdir',
          work,
          inp,
        ],
        ms,
      );
      const out = path.join(work, 'in.pdf');
      if (!fs.existsSync(out)) throw new Error('conversion_produced_no_pdf');
      return fs.readFileSync(out);
    } finally {
      fs.rmSync(work, { recursive: true, force: true });
    }
  });
export default multi({
  id: 'slide-converter',
  code: 'B10-022',
  group: 'content10',
  order: 4022,
  scope: 'session',
  who: ['staff'],
  st: 'B',
  closes: {
    'LC-154': [
      'B',
      'PowerPoint, OpenDocument and Word files are converted on the server to a PDF material that is presented and page-synchronised like any other PDF',
    ],
  },
  name: 'Slide converter: PowerPoint, OpenDocument and Word to a presentable PDF material',
  summary:
    'Staff pick an uploaded .pptx, .ppt, .odp, .docx, .doc, .odt or .rtf material. The server converts it with LibreOffice in an isolated profile (one conversion at a time, 3-minute limit), checks the result is a real PDF, counts its pages and stores it as a new published material named “<title> (slides)” with its own hash, which the normal Present button then shares with page synchronisation. The original upload is untouched. Needs LibreOffice (soffice) and poppler (pdfinfo) on the server.',
  actions: [
    act(
      'convert',
      'Convert to slides',
      'POST',
      '/api/v1/sessions/:sid/b10/presentation/convert',
      { type: 'kv' },
      { who: ['staff'], fields: [{ name: 'materialId', label: 'Material', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/b10/presentation/convert',
      { need: 'staff', status: 201 },
      async r => {
        const b = ctx.validate(r.body, { materialId: 'str:1..64' });
        const m = ctx.db.t('materials').get(b.materialId);
        if (!m || m.sessionId !== r.session.id || m.status !== 'published')
          throw new ctx.HttpError(404, 'material_not_found');
        const ver = m.versions.at(-1);
        if (!OFFICE.includes(ver.ext))
          throw new ctx.HttpError(415, 'not_a_convertible_document', { accepted: OFFICE });
        let pdf;
        try {
          pdf = await toPdf(ctx.matDir(m.id, ver.v), ver.ext);
        } catch (e) {
          throw new ctx.HttpError(502, 'conversion_failed', { message: e.message });
        }
        if (pdf.subarray(0, 5).toString() !== '%PDF-') throw new ctx.HttpError(502, 'conversion_not_a_pdf');
        const nm = ctx.db.t('materials').insert({
          sessionId: r.session.id,
          title: m.title.replace(/\.[^.]+$/, '') + ' (slides)',
          status: 'published',
          audience: m.audience || 'all',
          versions: [],
          currentVersion: 0,
          createdBy: r.user.id,
          convertedFrom: m.id,
        });
        const f = ctx.matDir(nm.id, 1);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, pdf, { mode: 0o444 });
        const sha = crypto.createHash('sha256').update(pdf.toString('latin1')).digest('hex');
        const pages = await pageCount(f);
        nm.versions.push({
          v: 1,
          name: nm.title + '.pdf',
          ext: 'pdf',
          size: pdf.length,
          sha256: sha,
          by: r.user.id,
          at: Date.now(),
          pages,
          sourceSha256: ver.sha256,
        });
        ctx.db.t('materials').update(nm.id, { currentVersion: 1, versions: nm.versions });
        ctx.log.audit(
          r,
          'b10.slides_converted',
          { from: m.id, to: nm.id, pages, sha256: sha, sourceSha256: ver.sha256 },
          nm.id,
        );
        ctx.bus.emit('material', nm);
        return { materialId: nm.id, pages, sha256: sha };
      },
    );
  },
});
