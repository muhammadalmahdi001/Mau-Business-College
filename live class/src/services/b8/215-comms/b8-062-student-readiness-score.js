// B8-062: 0–100 readiness for the next class (device check, materials opened, recent attendance); students under the bar get one nudge 30 minutes before.
import { watched, round } from '../../../lib/b8.js';
export const readiness = (ctx, uid, s) => {
  const now = Date.now();
  const dev =
    ctx.db
      .t('b3_device_reports')
      .count(d => d.userId === uid && (d.createdAt || d.ts || 0) > now - 14 * 86400000) > 0;
  const mats = ctx.db.t('materials').where(m => m.sessionId === s.id && m.status === 'published');
  const opened = mats.filter(m =>
    ctx.db.t('material_access').find(a => a.materialId === m.id && a.userId === uid),
  ).length;
  const prev = ctx.kit.endedSessions({ cohortId: ctx.kit.cls(s).cohortId }).slice(-3);
  const att = prev.filter(p =>
    ctx.kit.ATTENDED.includes(
      ctx.kit.statusOf(ctx.db.t('attendance').find(a => a.sessionId === p.id && a.userId === uid) || {}),
    ),
  ).length;
  const c = {
    device: dev ? 35 : 0,
    materials: mats.length ? Math.round((35 * opened) / mats.length) : 35,
    attendance: prev.length ? Math.round((30 * att) / prev.length) : 30,
  };
  const next =
    c.device < 35
      ? 'Run the device test before class'
      : c.materials < 35
        ? `Open the ${mats.length - opened} unread file(s)`
        : c.attendance < 30
          ? 'Join on time today'
          : 'You are ready';
  return { score: c.device + c.materials + c.attendance, parts: c, next };
};
export default watched({
  id: 'student-readiness-score',
  code: 'B8-062',
  group: 'comms8',
  order: 1406,
  who: ['student', 'trainer', 'admin'],
  need: { need: 'any' },
  path: '/api/v1/b8/comms/readiness',
  name: 'Student readiness score: how prepared a student is for the next class',
  summary:
    'Points: 35 for a device check in the last 14 days, up to 35 for the share of published files opened, up to 30 for attending the last three classes. A student below the bar (default 40) gets one reminder 30 minutes before the class naming the single most useful step. Students see their own score for the next class; staff pass a studentId.',
  fields: [{ name: 'studentId', label: 'Student (staff)', ref: 'students', optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'score', label: 'Readiness' },
    { key: 'next', label: 'Next step' },
  ],
  run(ctx, r) {
    const now = Date.now();
    let uid = r.user.id;
    if (r.user.role !== 'student' && r.query.studentId) uid = r.query.studentId;
    if (r.system) {
      const rows = [];
      for (const s of ctx.db
        .t('sessions')
        .where(
          s =>
            ['scheduled', 'open'].includes(s.status) &&
            s.plannedStart > now &&
            s.plannedStart - now <= 30 * 60000,
        ))
        for (const u of ctx.kit.rosterOf(s).filter(x => ctx.kit.user(x)?.role === 'student')) {
          const x = readiness(ctx, u, s);
          if (x.score < 40) {
            ctx.notify([u], {
              type: 'student.readiness',
              sessionId: s.id,
              title: 'Get ready for class',
              body: x.next + '.',
              dedupeKey: 'b8ready:' + s.id,
            });
            rows.push({ title: ctx.kit.cls(s).title, score: x.score, next: x.next });
          }
        }
      return { rows };
    }
    if (!ctx.kit.user(uid)) throw new ctx.HttpError(400, 'studentId_required');
    const nxt = ctx.views
      .forUser(ctx.kit.user(uid))
      .filter(s => ['scheduled', 'open'].includes(s.status) && s.plannedStart > now)
      .sort((a, b) => a.plannedStart - b.plannedStart)[0];
    if (!nxt) return { rows: [], summary: 'No upcoming class.' };
    const x = readiness(ctx, uid, nxt);
    return {
      rows: [{ title: ctx.kit.cls(nxt).title, score: x.score, next: x.next }],
      parts: x.parts,
      summary: `Readiness ${x.score}/100.`,
    };
  },
});
