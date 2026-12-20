// B4-040: finds recordings still "recording" or "finalizing" long after their class ended and alerts staff and admins.
import { autoUi } from '../../../core/kit.js';
const DEF = { graceMin: 15 };
export default {
  id: 'recording-stuck-watchdog',
  order: 255,
  group: 'autopilot2',
  codes: {
    'B4-040': ['B', 'Recording stuck watchdog: still recording/finalizing after the class ended → alert'],
  },
  ui: autoUi('recording-stuck-watchdog', {
    title: 'Recording stuck watchdog',
    summary:
      'Recordings whose state is still “recording” or “finalizing” more than the grace minutes after the class ended are reported once per recording to the lead and admins, so a lost upload is noticed before the retention clock matters.',
    def: DEF,
    labels: { graceMin: 'Grace after class end (min)' },
    rows: 'stuck',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'state', label: 'State' },
      { key: 'overdueMin', label: 'Minutes overdue' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const out = [];
      for (const rec of ctx.db.t('recordings').where(x => ['recording', 'finalizing'].includes(x.state))) {
        const s = ctx.db.t('sessions').get(rec.sessionId);
        if (!s || !['ended', 'archived'].includes(s.status) || !s.actualEnd) continue;
        const over = (Date.now() - s.actualEnd) / 60000 - c.graceMin;
        if (over > 0)
          out.push({ rec, s, title: ctx.kit.cls(s)?.title, state: rec.state, overdueMin: Math.round(over) });
      }
      return out;
    };
    ctx.kit.auto('recording-stuck-watchdog', DEF, {
      ranges: { graceMin: '1..1440' },
      title: 'Recording stuck watchdog',
      every: [
        120000,
        c => {
          let alerts = 0;
          for (const x of find(c))
            if (
              !ctx.kit.alert({
                kind: 'recording_stuck',
                key: 'rec_stuck:' + x.rec.id,
                ttlMs: 6 * 3600000,
                severity: 'warn',
                sessionId: x.s.id,
                alsoAdmins: true,
                text: `Recording for ${x.title} is still “${x.state}” ${x.overdueMin} minutes after the class ended.`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        stuck: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ rec, s, ...x }) => x),
      }),
    });
  },
};
