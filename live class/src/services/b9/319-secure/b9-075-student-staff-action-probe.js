// B9-075: ledger events where a student account did something that only staff should be able to do.
import { rpt, clamp } from '../../../lib/b9.js';
const STAFF_ONLY =
  /^(moderation\.|session\.(cancelled|rescheduled|started|ended)|attendance\.(corrected|approved)|recording\.(started|stopped|deleted)|quiz\.(created|opened|closed)|role\.|rbac\.)/;
export default rpt({
  id: 'student-staff-action-probe',
  code: 'B9-075',
  group: 'secure9',
  order: 2075,
  who: ['admin'],
  path: '/api/v1/b9/secure/student-staff-actions',
  name: 'Student doing staff things: privilege anomalies found in the ledger',
  summary:
    'Scans the ledger for events written by a student actor whose type belongs to staff-only families (moderation, starting or ending classes, attendance corrections, recording control, quiz administration, role changes). Every hit means an access rule failed or an account is mislabelled.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 60, optional: true }],
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'actor', label: 'Student' },
    { key: 'type', label: 'Event' },
    { key: 'target', label: 'Target' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 60, 1, 730) * 86400000;
    const rows = [];
    for (const e of ctx.audit.read())
      if (e.ts >= since && e.actorRole === 'student' && STAFF_ONLY.test(e.type))
        rows.push({
          at: e.ts,
          actor: ctx.kit.userName(e.actorId),
          type: e.type,
          target: e.targetId || e.sessionId || '',
        });
    return {
      rows: rows.reverse().slice(0, 300),
      summary: rows.length
        ? `${rows.length} privilege anomaly(ies) — investigate.`
        : 'No student-written staff actions found.',
    };
  },
});
