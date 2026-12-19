// B3-124: detects a many-at-once drop in a live class (several students disconnecting within a minute) and alerts staff that the cause is probably shared (trainer's connection, venue network, server) rather than each student's own.
import { autoUi } from '../../../core/kit.js';
const DEF = { windowSec: 60, minCount: 3, minSharePct: 30 };
export default {
  id: 'mass-disconnect-guard',
  order: 190,
  group: 'media',
  codes: {
    'B3-124': [
      'B',
      'Mass-disconnect guard: simultaneous drops in a live class → shared-cause alert to staff',
    ],
  },
  ui: {
    ...autoUi('mass-disconnect-guard', {
      title: 'Mass disconnects',
      summary:
        'Counts membership "disconnected" events in the last window per live class. If at least N people dropped and that is at least X% of the class, staff get one alert suggesting a shared cause. Reconnects are not subtracted: a recovered blip still tells you something was wrong.',
      def: DEF,
      labels: { windowSec: 'Window (s)', minCount: 'Minimum people', minSharePct: 'Minimum % of class' },
      rows: 'events',
      cols: [
        { key: 'title', label: 'Class' },
        { key: 'dropped', label: 'Dropped' },
        { key: 'sharePct', label: '% of class' },
        { key: 'at', label: 'At', fmt: 'time' },
      ],
    }),
    alsoInSession: true,
  },
  init(ctx) {
    const seen = [];
    const scan = c => {
      const now = Date.now();
      let n = 0;
      for (const s of ctx.kit.sessionsWhere(x => x.status === 'live')) {
        const recent = ctx.db
          .t('mevents')
          .where(e => e.sessionId === s.id && e.type === 'disconnected' && e.ts > now - c.windowSec * 1000);
        const who = new Set(recent.map(e => e.userId));
        const total = ctx.db
          .t('memberships')
          .count(m => m.sessionId === s.id && ['active', 'disconnected'].includes(m.state));
        if (!total || who.size < c.minCount || (100 * who.size) / total < c.minSharePct) continue;
        const sharePct = Math.round((100 * who.size) / total);
        const al = ctx.kit.alert({
          kind: 'media.mass_disconnect',
          key: `massdc:${s.id}:${Math.floor(now / 120000)}`,
          severity: 'high',
          sessionId: s.id,
          audience: ctx.kit.staffIdsOf(s),
          ttlMs: 600000,
          text: `${who.size} of ${total} people (${sharePct}%) dropped within ${c.windowSec}s. Likely a shared cause: check your own connection first, then the venue network.`,
        });
        if (!al.duplicate) {
          n++;
          seen.unshift({ title: ctx.kit.cls(s)?.title, dropped: who.size, sharePct, at: now });
          seen.length = Math.min(seen.length, 30);
        }
      }
      return { alerts: n };
    };
    ctx.kit.auto('mass-disconnect-guard', DEF, {
      ranges: { windowSec: '10..600', minCount: '2..21', minSharePct: '5..100' },
      title: 'Mass-disconnect guard',
      every: [10000, scan],
      extra: () => ({ events: seen }),
    });
  },
};
