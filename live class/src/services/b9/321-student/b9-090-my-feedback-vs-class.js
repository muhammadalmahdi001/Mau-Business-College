// B9-090: the ratings the student gave compared with the class mean for the same classes.
import { rpt, subject, avg, round } from '../../../lib/b9.js';
export default rpt({
  id: 'my-feedback-vs-class',
  code: 'B9-090',
  group: 'student9',
  order: 2090,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/feedback-vs-class',
  name: 'My feedback compared with the class: do I see lessons like everyone else?',
  summary:
    'For the classes where the student gave feedback, their clarity, pace and tech ratings next to the mean of everyone else’s ratings for the same class. Only the student’s own forms are shown; other people’s ratings contribute only the mean and only when at least 4 others replied.',
  fields: [{ name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'myClarity', label: 'My clarity' },
    { key: 'classClarity', label: 'Class clarity' },
    { key: 'myPace', label: 'My pace' },
    { key: 'classPace', label: 'Class pace' },
    { key: 'myTech', label: 'My tech' },
    { key: 'classTech', label: 'Class tech' },
  ],
  run(ctx, r) {
    const u = subject(ctx, r);
    const rows = [];
    for (const f of ctx.db.t('feedback').where(f => f.userId === u.id)) {
      const s = ctx.db.t('sessions').get(f.sessionId);
      if (!s) continue;
      const o = ctx.db.t('feedback').where(x => x.sessionId === f.sessionId && x.userId !== u.id);
      const m = k => (o.length >= 4 ? round(avg(o.map(x => x[k])), 2) : null);
      rows.push({
        title: ctx.kit.cls(s)?.title,
        myClarity: f.clarity,
        classClarity: m('clarity'),
        myPace: f.pace,
        classPace: m('pace'),
        myTech: f.tech,
        classTech: m('tech'),
      });
    }
    return { rows, summary: `${rows.length} feedback form(s) from this student.` };
  },
});
