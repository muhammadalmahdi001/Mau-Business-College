// B4-042: if students wait in a live class's waiting room and no lead or co-trainer is active, escalate to admins and other staff.
import { autoUi } from '../../../core/kit.js';
const DEF = { waitMin: 3 };
export default {
  id: 'waiting-room-escalator',
  order: 257,
  group: 'autopilot2',
  codes: {
    'B4-042': ['B', 'Waiting-room escalator: waiters with no staff present → alert to staff and admins'],
  },
  ui: autoUi('waiting-room-escalator', {
    title: 'Waiting-room escalator',
    summary:
      'In live or open classes, students waiting longer than the threshold while no lead or co-trainer is connected trigger one alert to all class staff and admins, so someone can admit them or start the class.',
    def: DEF,
    labels: { waitMin: 'Waiting longer than (min)' },
    rows: 'unattended',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'waiting', label: 'Waiting' },
      { key: 'oldestMin', label: 'Longest wait (min)' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const out = [];
      for (const s of ctx.kit.sessionsWhere(s => ['live', 'open'].includes(s.status))) {
        const w = ctx.kit.membersOf(
          s.id,
          m =>
            m.state === 'waiting' &&
            m.role === 'student' &&
            Date.now() - (m.requestedAt || m.createdAt) >= c.waitMin * 60000,
        );
        if (!w.length) continue;
        if (ctx.kit.membersOf(s.id, m => ['lead', 'co'].includes(m.role) && m.state === 'active').length)
          continue;
        out.push({
          s,
          title: ctx.kit.cls(s).title,
          waiting: w.length,
          oldestMin: Math.round(Math.max(...w.map(m => Date.now() - (m.requestedAt || m.createdAt))) / 60000),
        });
      }
      return out;
    };
    ctx.kit.auto('waiting-room-escalator', DEF, {
      ranges: { waitMin: '1..60' },
      title: 'Waiting-room escalator',
      every: [
        30000,
        c => {
          let alerts = 0;
          for (const x of find(c))
            if (
              !ctx.kit.alert({
                kind: 'waiting_unattended',
                key: 'wait_unatt:' + x.s.id,
                ttlMs: 10 * 60000,
                severity: 'warn',
                sessionId: x.s.id,
                alsoAdmins: true,
                text: `${x.waiting} student(s) have waited up to ${x.oldestMin} min for ${x.title} and no trainer is connected.`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        unattended: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
