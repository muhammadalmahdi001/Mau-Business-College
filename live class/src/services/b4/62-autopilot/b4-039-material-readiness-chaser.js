// B4-039: reminds a lead once when a class is within N hours and has no published materials.
import { autoUi } from '../../../core/kit.js';
const DEF = { hoursAhead: 24 };
export default {
  id: 'material-readiness-chaser',
  order: 254,
  group: 'autopilot2',
  codes: {
    'B4-039': ['B', 'Material chaser: no published materials N hours before class → lead reminded once'],
  },
  ui: autoUi('material-readiness-chaser', {
    title: 'Material chaser',
    summary:
      'Classes scheduled to start within the configured hours that still have zero published materials: the lead gets a single reminder (dedupe per class). The 10-minute readiness score (B3-012) still runs later; this is the early nudge.',
    def: DEF,
    labels: { hoursAhead: 'Hours before start' },
    rows: 'missing',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'inHours', label: 'Starts in (h)' },
    ],
  }),
  init(ctx) {
    const find = c =>
      ctx.kit.sessionsWhere(
        s =>
          ['scheduled', 'open'].includes(s.status) &&
          s.plannedStart > Date.now() &&
          s.plannedStart - Date.now() <= c.hoursAhead * 3600000 &&
          !ctx.db.t('materials').count(m => m.sessionId === s.id && m.status === 'published'),
      );
    ctx.kit.auto('material-readiness-chaser', DEF, {
      ranges: { hoursAhead: '1..168' },
      title: 'Material chaser',
      every: [
        600000,
        c => {
          let sent = 0;
          for (const s of find(c))
            sent += ctx.notify([ctx.kit.leadIdOf(s)], {
              type: 'b4.material_chase',
              title: 'No materials attached yet',
              body: `${ctx.kit.cls(s).title} starts soon and has no published materials.`,
              sessionId: s.id,
              dedupeKey: 'b4mat:' + s.id,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        missing: find(c)
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            title: ctx.kit.cls(s).title,
            inHours: Math.round((s.plannedStart - Date.now()) / 360000) / 10,
          })),
      }),
    });
  },
};
