// B8-020: pending attendance corrections older than the SLA, or with no real reason, are listed and the reviewing staff are nudged once each.
import { watched, clamp, nowOf, mine } from '../../../lib/b8.js';
export default watched({
  id: 'excusal-evidence-checker',
  code: 'B8-020',
  group: 'attend8',
  order: 1106,
  alert: 'attendance.excusal_backlog',
  path: '/api/v1/b8/attend/excusal-backlog',
  name: 'Excusal evidence checker: correction requests with no evidence or waiting too long',
  summary:
    'A pending correction is flagged when it has waited longer than the SLA (default 48 h) or its reason is shorter than 10 characters. The automatic run sends each flagged request’s class staff one reminder (never repeated).',
  fields: [{ name: 'slaHours', label: 'SLA (hours)', type: 'number', default: 48, optional: true }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'kind', label: 'Kind' },
    { key: 'ageH', label: 'Waiting (h)' },
    { key: 'problem', label: 'Problem' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      sla = clamp(r.query.slaHours, 48, 1, 720) * 3600000;
    const rows = [];
    for (const c of ctx.db.t('att_corrections').where(x => x.status === 'pending')) {
      const s = ctx.db.t('sessions').get(c.sessionId);
      if (!s || !mine(ctx, r, s)) continue;
      const age = now - c.createdAt,
        why = [];
      if (age > sla) why.push('over SLA');
      if (String(c.reason || '').trim().length < 10) why.push('reason too short');
      if (!why.length) continue;
      rows.push({
        student: ctx.kit.userName(c.userId),
        kind: c.kind,
        ageH: Math.round(age / 360000) / 10,
        problem: why.join(', '),
      });
      if (r.system)
        ctx.notify(ctx.kit.staffIdsOf(s), {
          type: 'attendance.correction_reminder',
          sessionId: s.id,
          title: 'Attendance request needs review',
          body: `${ctx.kit.userName(c.userId)}: ${why.join(', ')}.`,
          dedupeKey: 'b8c20:' + c.id,
        });
    }
    return { rows, summary: `${rows.length} request(s) flagged.` };
  },
});
