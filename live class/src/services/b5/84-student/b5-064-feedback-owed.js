// B5-064: classes a student attended in the last 14 days but has not yet rated, newest first.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'feedback-owed',
  code: 'B5-064',
  group: 'student',
  order: 385,
  who: ['student'],
  name: 'Feedback owed: recent classes I have not rated',
  summary:
    'Lists classes you attended (present, late or left early) that ended in the last 14 days and for which you have not submitted feedback. Your ratings are what trainers use to improve, and it takes under a minute.',
  actions: [
    get(
      'Owed',
      '/api/v1/b5/student/feedback-owed',
      tbl('rows', 'title|Class', 'endedAt|Ended|time', 'sessionId|Class id'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/student/feedback-owed', { need: 'any', roles: ['student'] }, r => {
      const since = Date.now() - 14 * 86400000;
      const rows = [];
      for (const v of ctx.kit.visibleSessions(r.user)) {
        const s = ctx.db.t('sessions').get(v.id);
        if (!s || s.status !== 'ended' || !s.actualEnd || s.actualEnd < since) continue;
        const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === r.user.id);
        if (!a || !ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))) continue;
        if (ctx.db.t('feedback').find(f => f.sessionId === s.id && f.userId === r.user.id)) continue;
        rows.push({ title: ctx.kit.cls(s).title, endedAt: s.actualEnd, sessionId: s.id });
      }
      return { rows: rows.sort((a, b) => b.endedAt - a.endedAt) };
    });
  },
});
