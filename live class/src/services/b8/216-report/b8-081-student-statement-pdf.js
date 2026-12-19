// B8-081: a student’s attendance statement for a date range as a PDF with an HMAC verification code that anyone can check publicly.
import { multi, sget, hmacHex, safeEq } from '../../../lib/b8.js';
export default multi({
  id: 'student-statement-pdf',
  code: 'B8-081',
  group: 'report8',
  order: 1511,
  who: ['student', 'trainer', 'admin'],
  name: 'Student attendance statement: PDF with a code that proves it is genuine',
  summary:
    'Per-class attendance of one student in a date range: classes, attended, late, absent, excused and the rate. Students get their own; staff name a student. A 16-character HMAC code over student, range and figures is printed; anyone can paste the figures into the public check route, which answers only valid or not valid and discloses nothing else.',
  actions: [
    sget(
      'Download statement',
      '/api/v1/b8/reports/statement.pdf',
      { type: 'download', file: 'statement.pdf' },
      {
        fields: [
          { name: 'studentId', label: 'Student (staff)', ref: 'students', optional: true },
          { name: 'from', label: 'From (YYYY-MM-DD)', type: 'text' },
          { name: 'to', label: 'To (YYYY-MM-DD)', type: 'text' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const key = () => ctx.cfg.secrets.tokenSecret + ':statement8';
    const code = (uid, from, to, f) =>
      hmacHex(key(), [uid, from, to, f.classes, f.attended, f.late, f.absent, f.excused].join('|'))
        .slice(0, 16)
        .toUpperCase();
    const figures = (uid, from, to) => {
      const f = { classes: 0, attended: 0, late: 0, absent: 0, excused: 0 };
      for (const s of ctx.kit.endedSessions({ since: from, until: to })) {
        if (!ctx.kit.rosterOf(s).includes(uid)) continue;
        const st = ctx.kit.statusOf(
          ctx.db.t('attendance').find(a => a.sessionId === s.id && a.userId === uid) || {},
        );
        f.classes++;
        if (st === 'present') f.attended++;
        else if (st === 'late') {
          f.attended++;
          f.late++;
        } else if (st === 'absent') f.absent++;
        else if (st === 'excused') f.excused++;
      }
      return f;
    };
    const range = r => {
      const D = /^\d{4}-\d{2}-\d{2}$/;
      if (!D.test(r.from || '') || !D.test(r.to || ''))
        throw new ctx.HttpError(400, 'dates_must_be_YYYY-MM-DD');
      const a = Date.parse(r.from + 'T00:00:00+03:00'),
        b = Date.parse(r.to + 'T00:00:00+03:00') + 86400000;
      if (!(b > a) || b - a > 400 * 86400000) throw new ctx.HttpError(400, 'bad_range');
      return [a, b];
    };
    ctx.route('GET', '/api/v1/b8/reports/statement.pdf', { need: 'any' }, r => {
      let uid = r.user.id;
      if (r.user.role !== 'student') uid = r.query.studentId;
      const u = ctx.kit.user(uid);
      if (!u || u.role !== 'student') throw new ctx.HttpError(400, 'studentId_required');
      const [a, b] = range(r.query);
      const f = figures(uid, a, b),
        c = code(uid, r.query.from, r.query.to, f);
      const rate =
        f.attended + f.absent ? Math.round((1000 * f.attended) / (f.attended + f.absent)) / 10 + '%' : '-';
      ctx.kit.audit(
        'report.exported',
        { report: 'statement8.pdf', studentId: uid, code: c },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        __raw: {
          body: ctx.b3.pdf.build({
            title: `Attendance statement: ${u.name}`,
            subtitle: `${r.query.from} to ${r.query.to}`,
            footer: `Verification code ${c}`,
            blocks: [
              {
                type: 'kv',
                pairs: [
                  ['Student ID', u.externalId || ''],
                  ['Classes held', String(f.classes)],
                  ['Attended', String(f.attended)],
                  ['of which late', String(f.late)],
                  ['Absent', String(f.absent)],
                  ['Excused', String(f.excused)],
                  ['Rate', rate],
                  ['Verification code', c],
                ],
              },
              {
                type: 'p',
                text: 'Rate = attended ÷ (attended + absent). Excused classes are not counted. The code can be checked on the college’s verification page.',
              },
            ],
          }),
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': 'attachment; filename="statement.pdf"',
            'x-verification-code': c,
          },
        },
      };
    });
    ctx.route('GET', '/api/v1/b8/public/statement-check', { public: true }, r => {
      const q = r.query;
      const f = {
        classes: +q.classes,
        attended: +q.attended,
        late: +q.late,
        absent: +q.absent,
        excused: +q.excused,
      };
      if (!q.studentId || !q.code || Object.values(f).some(v => !Number.isInteger(v)))
        throw new ctx.HttpError(400, 'bad_query');
      range(q);
      return { valid: safeEq(String(q.code).toUpperCase(), code(q.studentId, q.from, q.to, f)) };
    });
  },
});
