// B5-035: autonomous: warns admins once per recording before it is automatically disposed under its class retention period, unless a legal hold applies.
import { autoUi } from '../../../core/kit.js';
const DEF = { warnDays: 14 };
export default {
  id: 'retention-expiry-warner',
  order: 345,
  group: 'autopilot3',
  codes: { 'B5-035': ['B', 'Retention expiry warner: recordings about to be disposed'] },
  ui: autoUi('retention-expiry-warner', {
    title: 'Retention expiry warner',
    summary:
      'Disposal happens when a class has been over longer than its retention days (the same rule the retention job uses). Recordings that will cross that line within the warning window, and are not under a legal hold, are listed and the admins notified once per recording.',
    def: DEF,
    labels: { warnDays: 'Warn this many days ahead' },
    rows: 'expiring',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'state', label: 'State' },
      { key: 'daysLeft', label: 'Days left' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      for (const x of ctx.db
        .t('recordings')
        .where(x => ['complete', 'incomplete', 'failed', 'interrupted'].includes(x.state))) {
        const s = ctx.db.t('sessions').get(x.sessionId);
        const k = s && ctx.kit.cls(s);
        if (!k) continue;
        if (ctx.db.t('legal_holds').find(h => h.sessionId === s.id && !h.releasedAt)) continue;
        const expiry = (s.actualEnd || s.plannedEnd) + (k.policy.retentionDays || 365) * 86400000;
        const days = (expiry - now) / 86400000;
        if (days <= c.warnDays && days > -1)
          out.push({
            rec: x,
            s,
            title: k.title,
            state: x.state,
            daysLeft: Math.max(0, Math.round(days * 10) / 10),
          });
      }
      return out;
    };
    ctx.kit.auto('retention-expiry-warner', DEF, {
      ranges: { warnDays: '1..365' },
      title: 'Retention expiry warner',
      every: [
        6 * 3600000,
        c => {
          let sent = 0;
          for (const x of find(c))
            sent += ctx.notify(ctx.kit.adminIds(), {
              type: 'b5.retention_expiry',
              title: 'Recording will be disposed soon',
              body: `The recording of “${x.title}” reaches its retention limit in ${x.daysLeft} days. Place a legal hold if it must be kept.`,
              sessionId: x.s.id,
              dedupeKey: 'b5rexp:' + x.rec.id,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({ expiring: r.user.role === 'admin' ? find(c).map(({ rec, s, ...x }) => x) : [] }),
    });
  },
};
