// B8-068: each student’s own week in one message on Sunday evening: attendance, quizzes, what is next, unread materials. One per ISO week.
import { multi, sget, act, lp, isoWeek, b8t } from '../../../lib/b8.js';
export const summary = (ctx, uid, now) => {
  const from = now - 7 * 86400000;
  const sess = ctx.kit
    .endedSessions({ since: from, until: now })
    .filter(s => ctx.kit.rosterOf(s).includes(uid));
  let a = 0,
    n = 0;
  for (const s of sess) {
    const st = ctx.kit.statusOf(
      ctx.db.t('attendance').find(x => x.sessionId === s.id && x.userId === uid) || {},
    );
    if (ctx.kit.ATTENDED.includes(st)) {
      a++;
      n++;
    } else if (st === 'absent') n++;
  }
  const quizzes = ctx.db.t('quiz_attempts').count(x => x.userId === uid && x.submittedAt >= from);
  const nxt = ctx.views
    .forUser(ctx.kit.user(uid))
    .filter(
      s =>
        ['scheduled', 'open'].includes(s.status) &&
        s.plannedStart > now &&
        s.plannedStart < now + 7 * 86400000,
    );
  const unread = ctx.db
    .t('materials')
    .where(m => m.status === 'published' && nxt.some(s => s.id === m.sessionId))
    .filter(m => !ctx.db.t('material_access').find(x => x.materialId === m.id && x.userId === uid)).length;
  return { attended: a, counted: n, quizzes, upcoming: nxt.length, unreadMaterials: unread };
};
export default multi({
  id: 'weekly-student-summary',
  code: 'B8-068',
  group: 'comms8',
  order: 1412,
  who: ['student', 'trainer', 'admin'],
  name: 'Weekly student summary: one personal message each Sunday evening',
  summary:
    'From Sunday 18:00 (Nairobi) every active student is sent one summary per ISO week: classes attended of those held in the last 7 days, quizzes submitted, classes coming up in the next 7 days and unopened files for them. Students can also open their own summary any time; an admin can send a week’s summaries now.',
  actions: [
    sget(
      'My week',
      '/api/v1/b8/comms/weekly-summary',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['student'] },
    ),
    act(
      'send',
      'Send this week now',
      'POST',
      '/api/v1/b8/comms/weekly-summary/send',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [], confirm: 'Send this week’s summaries to every student?' },
    ),
  ],
  routes(ctx) {
    const text = x =>
      `Attended ${x.attended} of ${x.counted} class(es); ${x.quizzes} quiz(zes) submitted; ${x.upcoming} class(es) next week; ${x.unreadMaterials} unopened file(s).`;
    const send = (now, force) => {
      const p = lp(now);
      if (!force && !(p.wd === 0 && p.hh >= 18)) return { sent: 0, reason: 'not Sunday evening' };
      let sent = 0;
      for (const u of ctx.db.t('users').where(u => u.role === 'student' && u.active)) {
        const x = summary(ctx, u.id, now);
        if (!x.counted && !x.upcoming && !x.quizzes) continue;
        sent += ctx.notify([u.id], {
          type: 'student.weekly',
          title: 'Your week at a glance',
          body: text(x),
          dedupeKey: 'b8week:' + isoWeek(now),
        }).length;
      }
      return { sent, week: isoWeek(now) };
    };
    ctx.kit.every('weekly-student-summary', 1800000, async () => send(Date.now(), false), {
      title: 'Weekly student summary',
    });
    ctx.route('GET', '/api/v1/b8/comms/weekly-summary', { need: 'any' }, r => {
      let uid = r.user.id;
      if (['trainer', 'admin'].includes(r.user.role)) {
        uid = r.query.studentId;
        if (!ctx.kit.user(uid)) throw new ctx.HttpError(400, 'studentId_required');
      }
      return { result: { ...summary(ctx, uid, Date.now()), message: text(summary(ctx, uid, Date.now())) } };
    });
    ctx.route('POST', '/api/v1/b8/comms/weekly-summary/send', { need: 'admin' }, r => ({
      result: send(Number(r.body?.asOf) || Date.now(), true),
    }));
  },
});
