// B4-051: marks members still "active/disconnected/waiting" in classes that ended as having left, so counts and seats are consistent.
import { autoUi } from '../../../core/kit.js';
const DEF = { graceMin: 5 };
export default {
  id: 'ghost-member-healer',
  order: 266,
  group: 'autopilot2',
  codes: {
    'B4-051': [
      'B',
      'Ghost-member healer: members left “present” in ended classes are closed with the real end time',
    ],
  },
  ui: autoUi('ghost-member-healer', {
    title: 'Ghost-member healer',
    summary:
      'In classes ended, cancelled or archived more than the grace minutes ago, memberships still active, disconnected or waiting are set to “left” with the class end time as leftAt. Attendance already computed is not altered.',
    def: DEF,
    labels: { graceMin: 'Grace after class end (min)' },
    rows: 'ghosts',
    cols: [
      { key: 'klass', label: 'Class' },
      { key: 'state', label: 'State' },
      { key: 'n', label: 'Members' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const M = () => ctx.db.t('memberships');
    const find = c => {
      const out = [];
      for (const m of M().where(m => ['active', 'disconnected', 'waiting'].includes(m.state))) {
        const s = ctx.db.t('sessions').get(m.sessionId);
        if (!s || !['ended', 'cancelled', 'archived'].includes(s.status)) continue;
        const end = s.actualEnd || s.plannedEnd;
        if (Date.now() - end > c.graceMin * 60000) out.push({ m, s, end });
      }
      return out;
    };
    ctx.kit.auto('ghost-member-healer', DEF, {
      ranges: { graceMin: '1..1440' },
      title: 'Ghost-member healer',
      every: [
        300000,
        c => {
          const l = find(c);
          for (const x of l) M().update(x.m.id, { state: 'left', leftAt: x.m.leftAt || x.end });
          if (l.length) ctx.kit.audit('b4.members.healed', { n: l.length });
          return { healed: l.length };
        },
      ],
      extra: (r, c) => {
        const g = new Map();
        for (const x of find(c)) {
          const k = x.s.id + '|' + x.m.state;
          const e = g.get(k) || { klass: ctx.kit.cls(x.s)?.title, state: x.m.state, n: 0 };
          e.n++;
          g.set(k, e);
        }
        return { ghosts: [...g.values()] };
      },
    });
  },
};
