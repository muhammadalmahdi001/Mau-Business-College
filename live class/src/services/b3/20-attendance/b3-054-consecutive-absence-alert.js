// B3-054: alerts when a student has been absent for the last K classes in a row (earlier and sharper than a percentage threshold).
import { autoUi } from '../../../core/kit.js';
const DEF = { k: 3, notifyStudents: true };
export default {
  id: 'consecutive-absence-alert',
  order: 131.1,
  group: 'attendance',
  codes: {
    'B3-054': ['B', 'Consecutive-absence alert: K absences in a row → trainer alert and welfare message'],
  },
  ui: autoUi('consecutive-absence-alert', {
    title: 'Consecutive absences',
    summary:
      "Looks at the K most recent counted classes per student (excused/pending ignored). If all are absent the cohort's trainers are alerted and the student receives a caring check-in message.",
    def: DEF,
    labels: { k: 'Absences in a row', notifyStudents: 'Message the student' },
    rows: 'streaks',
    cols: [
      { key: 'cohortId', label: 'Cohort' },
      { key: 'name', label: 'Student' },
      { key: 'run', label: 'Absences in a row' },
    ],
  }),
  init(ctx) {
    const scan = c => {
      const out = [];
      for (const cohortId of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(x => x.cohortId),
      )) {
        const M = ctx.kit.matrix({ cohortId });
        for (const uid of M.students) {
          let run = 0,
            lastSid = null;
          for (const s of [...M.sessions].reverse()) {
            const st = M.status(s.id, uid);
            if (st === 'absent') {
              run++;
              lastSid ??= s.id;
            } else if (ctx.kit.ATTENDED.includes(st)) break;
          }
          if (run >= c.k) out.push({ cohortId, userId: uid, name: ctx.kit.userName(uid), run, lastSid });
        }
      }
      return out;
    };
    ctx.kit.auto('consecutive-absence-alert', DEF, {
      ranges: { k: '2..20' },
      title: 'Consecutive absences',
      every: [
        1800000,
        c => {
          let alerts = 0,
            msgs = 0;
          for (const x of scan(c)) {
            const staff = [
              ...new Set(
                ctx.kit
                  .sessionsWhere((s, cl) => cl.cohortId === x.cohortId)
                  .flatMap(s => ctx.kit.staffIdsOf(s)),
              ),
            ];
            const al = ctx.kit.alert({
              kind: 'attendance.consecutive_absence',
              key: `abs:${x.userId}:${x.lastSid}`,
              severity: 'warn',
              audience: staff,
              ttlMs: 14 * 86400000,
              text: `${x.name} (${x.cohortId}) has missed ${x.run} classes in a row.`,
            });
            if (!al.duplicate) alerts++;
            if (c.notifyStudents)
              msgs += ctx.notify([x.userId], {
                type: 'attendance.checkin',
                title: 'We missed you in class',
                body: `You have not joined the last ${x.run} classes. If you need help joining or catching up, contact your trainer.`,
                dedupeKey: `absn:${x.userId}:${x.lastSid}`,
              }).length;
          }
          return { alerts, msgs };
        },
      ],
      extra: (r, c) => ({ streaks: scan(c).filter(x => ctx.kit.canSeeCohort(r.user, x.cohortId)) }),
    });
  },
};
