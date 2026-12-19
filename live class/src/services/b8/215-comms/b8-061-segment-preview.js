// B8-061: an audience rule (cohort, attendance below x, absences, materials not opened) previewed as a head-count before an announcement is sent to it.
import { multi, sget, act, b8t, pct } from '../../../lib/b8.js';
import crypto from 'node:crypto';
const pick = (ctx, r, src) => {
  const cid = String(src.cohortId || '');
  if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
  ctx.kit.needCohort(r, cid);
  const maxPct =
      src.maxAttendancePct === undefined || src.maxAttendancePct === '' ? null : Number(src.maxAttendancePct),
    minAbs = Number(src.minAbsences) || 0,
    unopened =
      src.unopenedMaterials === true || src.unopenedMaterials === 'true' || src.unopenedMaterials === 'on';
  if (maxPct !== null && !(maxPct >= 0 && maxPct <= 100))
    throw new ctx.HttpError(400, 'bad_maxAttendancePct');
  const mx = ctx.kit.matrix({ cohortId: cid });
  const mats = ctx.db.t('materials').where(m => m.status === 'published');
  const out = [];
  for (const u of ctx.kit.cohortUserIds(cid).filter(x => ctx.kit.user(x)?.role === 'student')) {
    const rate = mx.rate(u);
    const abs = mx.sessions.filter(s => mx.status(s.id, u) === 'absent').length;
    if (maxPct !== null && !(rate.pct !== null && rate.pct < maxPct)) continue;
    if (abs < minAbs) continue;
    if (unopened && ctx.db.t('material_access').count(a => a.userId === u) > 0) continue;
    out.push(u);
  }
  return { cid, ids: out };
};
export default multi({
  id: 'segment-preview',
  code: 'B8-061',
  group: 'comms8',
  order: 1405,
  name: 'Audience segment preview: who a rule would reach before the message goes out',
  summary:
    'Rule fields: cohort, attendance below a percentage, at least n absences, and/or “has not opened any material”. Preview returns the head-count and, for staff, the names. Send delivers one announcement to exactly that audience (max 500) and cannot be sent twice with the same text to the same rule on one day.',
  actions: [
    sget(
      'Preview audience',
      '/api/v1/b8/comms/segment',
      { type: 'table', rows: 'rows', cols: [{ key: 'name', label: 'Student' }], note: 'summary' },
      {
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'maxAttendancePct', label: 'Attendance below %', type: 'number', optional: true },
          { name: 'minAbsences', label: 'At least absences', type: 'number', optional: true },
          {
            name: 'unopenedMaterials',
            label: 'Never opened a material',
            type: 'checkbox',
            default: false,
            optional: true,
          },
        ],
      },
    ),
    act(
      'send',
      'Send announcement',
      'POST',
      '/api/v1/b8/comms/segment/send',
      { type: 'kv', path: 'result' },
      {
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'maxAttendancePct', label: 'Attendance below %', type: 'number', optional: true },
          { name: 'minAbsences', label: 'At least absences', type: 'number', optional: true },
          { name: 'title', label: 'Title', type: 'text' },
          { name: 'body', label: 'Message', type: 'text' },
        ],
        confirm: 'Send to this audience?',
      },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b8/comms/segment', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const s = pick(ctx, r, r.query);
      return {
        rows: s.ids.map(u => ({ name: ctx.kit.userName(u) })),
        count: s.ids.length,
        summary: `${s.ids.length} student(s) match.`,
      };
    });
    ctx.route('POST', '/api/v1/b8/comms/segment/send', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = r.body || {};
      const title = String(b.title || '').trim(),
        body = String(b.body || '').trim();
      if (title.length < 3 || title.length > 80 || body.length < 3 || body.length > 600)
        throw new ctx.HttpError(400, 'title_or_body_length');
      const s = pick(ctx, r, b);
      if (!s.ids.length) throw new ctx.HttpError(409, 'empty_audience');
      if (s.ids.length > 500) throw new ctx.HttpError(400, 'audience_over_500');
      const key =
        'b8seg:' +
        crypto
          .createHash('sha256')
          .update(
            [
              s.cid,
              b.maxAttendancePct,
              b.minAbsences,
              title,
              body,
              new Date().toISOString().slice(0, 10),
            ].join('|'),
          )
          .digest('hex')
          .slice(0, 24);
      const made = ctx.notify(s.ids, { type: 'announcement.segment', title, body, dedupeKey: key });
      b8t(ctx)('segment_sends').insert({
        by: r.user.id,
        cohortId: s.cid,
        audience: s.ids.length,
        delivered: made.length,
        key,
      });
      ctx.log.audit(r, 'b8.segment_send', {
        cohortId: s.cid,
        audience: s.ids.length,
        delivered: made.length,
      });
      return {
        result: { audience: s.ids.length, delivered: made.length, duplicateSuppressed: made.length === 0 },
      };
    });
  },
});
