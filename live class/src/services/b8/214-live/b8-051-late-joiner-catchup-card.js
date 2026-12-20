// B8-051: a student who joined late is given a personal card of what they missed: polls, files, agenda progress and answered questions.
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'late-joiner-catchup-card',
  code: 'B8-051',
  group: 'live8',
  order: 1309,
  scope: 'session',
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/sessions/:sid/b8/catchup-card',
  need: { need: 'member' },
  name: 'Late-joiner catch-up card: what happened before the student arrived',
  summary:
    'Minutes missed = the student’s admission time − the class start. Lists polls opened and files published since the start, agenda items finished and questions already answered, so the student can catch up without interrupting. Students see their own card; staff can pass a studentId.',
  cols: [
    { key: 'kind', label: 'What' },
    { key: 'text', label: 'Detail' },
  ],
  run(ctx, r) {
    let uid = r.user.id;
    if (['trainer', 'admin'].includes(r.user.role) && r.query.studentId) uid = r.query.studentId;
    const s = r.session;
    const m = ctx.db
      .t('memberships')
      .find(x => x.sessionId === s.id && x.userId === uid && x.role === 'student');
    if (!m) throw new ctx.HttpError(404, 'not_a_student_member');
    const joined = m.admittedAt || m.joinedAt || Date.now();
    const start = s.actualStart || s.plannedStart;
    const missed = Math.max(0, Math.round((joined - start) / 60000));
    const rows = [];
    if (missed >= 1) {
      for (const p of ctx.db
        .t('polls')
        .where(p => p.sessionId === s.id && p.status !== 'draft' && p.createdAt < joined))
        rows.push({ kind: 'poll', text: `${p.title} (${p.status})` });
      for (const x of ctx.db
        .t('materials')
        .where(x => x.sessionId === s.id && x.status === 'published' && x.createdAt < joined))
        rows.push({ kind: 'file', text: x.name || x.title || x.id });
      const ag = ctx.sstate(s.id, 'agenda', { items: [] });
      for (const i of ag.items.filter(i => i.done)) rows.push({ kind: 'agenda done', text: i.title });
      for (const q of ctx.db
        .t('questions')
        .where(q => q.sessionId === s.id && q.status === 'answered' && q.createdAt < joined))
        rows.push({ kind: 'question answered', text: q.text + (q.answer ? ' → ' + q.answer : '') });
    }
    return {
      rows,
      minutesMissed: missed,
      summary:
        missed < 1
          ? 'You joined on time; nothing missed.'
          : `You joined ${missed} minute(s) after the start.`,
    };
  },
});
