// B8-084: one ZIP for a cohort and period: register PDF, closing report, outcome evidence, evidence completeness and a SHA-256 manifest.
import crypto from 'node:crypto';
import { multi, sget, zipBuild, csvRows, lp } from '../../../lib/b8.js';
import { register } from './b8-071-monthly-register-pdf.js';
import { closing } from './b8-073-term-closing-report.js';
import { completeness } from './b8-077-evidence-completeness.js';
export default multi({
  id: 'audit-pack-assembler',
  code: 'B8-084',
  group: 'report8',
  order: 1514,
  who: ['admin'],
  name: 'Audit pack: one ZIP of registers, closing figures and evidence tables with a hash manifest',
  summary:
    'For a cohort and date range (at most 400 days) builds one ZIP: a register PDF per month with classes, closing.json (the term closing figures), evidence-completeness.csv, outcomes.csv and manifest.json giving size and SHA-256 of each file. Admin only; every pack is ledgered with the manifest’s own hash.',
  actions: [
    sget(
      'Download audit pack',
      '/api/v1/b8/reports/audit-pack.zip',
      { type: 'download', file: 'audit-pack.zip' },
      {
        who: ['admin'],
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'from', label: 'From (YYYY-MM-DD)', type: 'text' },
          { name: 'to', label: 'To (YYYY-MM-DD)', type: 'text' },
        ],
      },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/reports/audit-pack.zip', { need: 'admin' }, r => {
      const cid = String(r.query.cohortId || ''),
        D = /^\d{4}-\d{2}-\d{2}$/;
      if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
      if (!D.test(r.query.from || '') || !D.test(r.query.to || ''))
        throw new ctx.HttpError(400, 'dates_must_be_YYYY-MM-DD');
      const a = Date.parse(r.query.from + 'T00:00:00+03:00'),
        b = Date.parse(r.query.to + 'T00:00:00+03:00') + 86400000;
      if (!(b > a) || b - a > 400 * 86400000) throw new ctx.HttpError(400, 'bad_range');
      const files = [];
      const months = new Set();
      for (let t = a; t < b; t += 7 * 86400000) months.add(lp(t).key.slice(0, 7));
      months.add(lp(b - 1).key.slice(0, 7));
      for (const ym of [...months].sort()) {
        const { sess, rows } = register(ctx, cid, ym);
        if (!sess.length || sess.length > 14) continue;
        const cols = [
          { key: 'name', label: 'Student', w: 4 },
          { key: 'ext', label: 'ID', w: 2 },
          ...sess.map((s, i) => ({
            key: 'c' + i,
            label: ctx.kit.tz.dayKey(s.actualStart || s.plannedStart).slice(8),
            w: 1,
          })),
          { key: 'rate', label: 'Rate', w: 1.3 },
        ];
        files.push({
          name: `register-${ym}.pdf`,
          data: ctx.b3.pdf.build({
            title: `Monthly register ${ym}: ${cid}`,
            subtitle: 'Audit pack',
            footer: 'Confidential',
            blocks: [{ type: 'table', cols, rows }],
          }),
        });
      }
      files.push({ name: 'closing.json', data: JSON.stringify(closing(ctx, cid, a, b), null, 2) });
      const ev = completeness(ctx, cid);
      files.push({
        name: 'evidence-completeness.csv',
        data: csvRows([
          ['class', 'held', 'evidence_pct', 'missing'],
          ...ev.map(x => [x.title, x.held, x.evidencePct ?? '', x.missing]),
        ]),
      });
      const oc = [];
      for (const k of ctx.db.t('classes').where(k => k.cohortId === cid))
        for (const o of k.outcomes || []) oc.push([k.title, String(o)]);
      files.push({ name: 'outcomes.csv', data: csvRows([['class', 'outcome'], ...oc]) });
      const manifest = {
        cohortId: cid,
        from: r.query.from,
        to: r.query.to,
        files: files.map(f => ({
          name: f.name,
          bytes: Buffer.byteLength(f.data),
          sha256: crypto.createHash('sha256').update(f.data).digest('hex'),
        })),
      };
      const mj = JSON.stringify(manifest, null, 2);
      files.push({ name: 'manifest.json', data: mj });
      ctx.kit.audit(
        'report.exported',
        {
          report: 'audit-pack8.zip',
          cohortId: cid,
          manifestSha256: crypto.createHash('sha256').update(mj).digest('hex'),
        },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        __raw: {
          body: zipBuild(files),
          headers: {
            'content-type': 'application/zip',
            'content-disposition': `attachment; filename="audit-pack-${cid}.zip"`,
          },
        },
      };
    });
  },
});
