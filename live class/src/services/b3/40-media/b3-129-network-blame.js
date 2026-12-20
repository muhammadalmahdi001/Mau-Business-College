// B3-129: separates "this student's own network" from "the whole class had a bad moment" by looking at how many people were poor at the same time, so the trainer knows whether to blame the venue/trainer link or advise individuals.
export default {
  id: 'network-blame',
  order: 190.5,
  group: 'media',
  codes: {
    'B3-129': [
      'B',
      'Network blame: class-wide bad windows vs individual weak links, from timed quality samples',
    ],
  },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Network blame',
    summary:
      'Quality samples are grouped into 60-second windows. If ≥50% of the people sampled in a window were poor, the window is "class-wide" (look at the trainer\'s link, venue or server). A student poor in many windows that were NOT class-wide has a personal problem.',
    actions: [
      {
        id: 'run',
        label: 'Analyse',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/network-blame',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'poorOwn', label: 'Poor in normal windows' },
            { key: 'poorClassWide', label: 'Poor in class-wide windows' },
            { key: 'verdict', label: 'Verdict' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b3/network-blame', { need: 'teaching' }, r => {
      const q = ctx.db.t('quality').where(x => x.sessionId === r.session.id);
      const w = new Map();
      for (const x of q) {
        const k = Math.floor(x.ts / 60000);
        const e = w.get(k) || { users: new Map() };
        const u = e.users.get(x.userId) || { n: 0, poor: 0 };
        u.n++;
        if (x.tier === 'poor') u.poor++;
        e.users.set(x.userId, u);
        w.set(k, e);
      }
      const wide = new Set();
      for (const [k, e] of w) {
        const us = [...e.users.values()];
        if (us.length >= 4 && us.filter(u => u.poor / u.n >= 0.5).length / us.length >= 0.5) wide.add(k);
      }
      const by = new Map();
      for (const [k, e] of w)
        for (const [uid, u] of e.users) {
          if (u.poor / u.n < 0.5) continue;
          const s = by.get(uid) || { own: 0, wide: 0 };
          wide.has(k) ? s.wide++ : s.own++;
          by.set(uid, s);
        }
      return {
        classWideWindows: wide.size,
        windows: w.size,
        students: [...by.entries()]
          .map(([uid, s]) => ({
            userId: uid,
            name: ctx.kit.userName(uid),
            poorOwn: s.own,
            poorClassWide: s.wide,
            verdict:
              s.own >= 3
                ? 'personal connection problem: advise audio-only / move closer to router'
                : s.wide > s.own
                  ? 'affected by class-wide issue'
                  : 'occasional',
          }))
          .sort((a, c) => c.poorOwn - a.poorOwn),
      };
    });
  },
};
