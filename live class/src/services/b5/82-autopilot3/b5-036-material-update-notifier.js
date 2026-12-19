// B5-036: autonomous: when a published material gets a new version, the class's students are told once for that version.
import { autoUi } from '../../../core/kit.js';
const DEF = { withinHours: 24 };
export default {
  id: 'material-update-notifier',
  order: 346,
  group: 'autopilot3',
  codes: {
    'B5-036': ['B', 'Material update notifier: students told when a published file gets a new version'],
  },
  ui: autoUi('material-update-notifier', {
    title: 'Material update notifier',
    summary:
      'Looks at published materials with more than one version whose newest version was uploaded within the window. Each roster student gets one notification per material version, so a re-upload is never silently missed.',
    def: DEF,
    labels: { withinHours: 'New version within (h)' },
    rows: 'recent',
    cols: [
      { key: 'name', label: 'Material' },
      { key: 'version', label: 'Version' },
      { key: 'at', label: 'Uploaded', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now();
      const out = [];
      for (const m of ctx.db
        .t('materials')
        .where(m => m.status === 'published' && m.currentVersion > 1 && m.versions?.length)) {
        const v = m.versions[m.versions.length - 1];
        if (!v || now - v.at > c.withinHours * 3600000) continue;
        const s = ctx.db.t('sessions').get(m.sessionId);
        if (!s) continue;
        out.push({ m, s, name: m.title, version: m.currentVersion, at: v.at });
      }
      return out;
    };
    ctx.kit.auto('material-update-notifier', DEF, {
      ranges: { withinHours: '1..720' },
      title: 'Material update notifier',
      every: [
        300000,
        c => {
          let sent = 0;
          for (const x of find(c))
            sent += ctx.notify(
              ctx.kit.rosterOf(x.s).filter(u => ctx.db.t('users').get(u)?.role === 'student'),
              {
                type: 'b5.material_update',
                title: 'Updated material',
                body: `“${x.name}” for ${ctx.kit.cls(x.s).title} was replaced by version ${x.version}.`,
                sessionId: x.s.id,
                dedupeKey: `b5mat:${x.m.id}:${x.version}`,
              },
            ).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        recent: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ m, s, ...x }) => x),
      }),
    });
  },
};
