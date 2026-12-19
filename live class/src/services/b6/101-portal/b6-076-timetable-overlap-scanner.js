// B6-076: autonomous: finds scheduled classes that overlap for the same trainer, room or cohort and keeps a conflict list with the cause, even for classes that arrived through imports.
import { autoSvc } from '../../../lib/b6.js';
const scan = ctx => {
  const live = ctx.db
    .t('sessions')
    .where(s => ['scheduled', 'open'].includes(s.status) && s.plannedEnd > Date.now())
    .sort((a, b) => a.plannedStart - b.plannedStart);
  const cls = id => ctx.db.t('classes').get(id) || {};
  const out = [];
  for (let i = 0; i < live.length; i++)
    for (let j = i + 1; j < live.length && live[j].plannedStart < live[i].plannedEnd; j++) {
      const a = live[i],
        b = live[j],
        ca = cls(a.classId),
        cb = cls(b.classId);
      const lead = a.substituteLeadId || ca.leadId;
      const why = [];
      if (lead && lead === (b.substituteLeadId || cb.leadId)) why.push('trainer');
      if (ca.roomId && ca.roomId === cb.roomId) why.push('room');
      if (ca.cohortId && ca.cohortId === cb.cohortId) why.push('cohort');
      if (why.length)
        out.push({
          a: a.id,
          b: b.id,
          titleA: ca.title,
          titleB: cb.title,
          start: Math.max(a.plannedStart, b.plannedStart),
          why: why.join(' + '),
        });
    }
  return out;
};
export default autoSvc({
  id: 'timetable-overlap-scanner',
  code: 'B6-076',
  group: 'portal6',
  order: 724,
  st: 'P',
  name: 'Timetable overlap scanner: trainer, room and cohort clashes among all scheduled classes',
  closes: {
    'LC-524': [
      'P',
      'Clashes found in everything scheduled, including imported classes; the import path’s own conflict list was not changed',
    ],
  },
  limit:
    'Scans classes already in the system. It does not alter the import service’s conflict handling, which is where the audit found the unrecorded conflict.',
  summary:
    'Every ten minutes all upcoming classes are compared in start order. A pair that shares a trainer (or substitute), a room or a cohort and overlaps in time is listed with the cause; new clashes alert the administrators.',
  def: {},
  everyMs: 600000,
  rows: 'rows',
  cols: [
    { key: 'titleA', label: 'Class A' },
    { key: 'titleB', label: 'Class B' },
    { key: 'start', label: 'Overlap from', fmt: 'time' },
    { key: 'why', label: 'Shared' },
  ],
  run(ctx) {
    const f = scan(ctx);
    for (const x of f)
      ctx.kit.alert({
        kind: 'timetable.overlap',
        severity: 'warning',
        text: `${x.titleA} and ${x.titleB} overlap (${x.why}).`,
        audience: 'admins',
        key: `b6:ov:${x.a}:${x.b}`,
        ttlMs: 864e5,
      });
    return { overlaps: f.length };
  },
  extra: ctx => ({ rows: scan(ctx) }),
});
