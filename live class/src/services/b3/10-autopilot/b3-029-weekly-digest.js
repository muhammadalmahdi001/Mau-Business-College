// B3-029: every Monday morning (cron, Nairobi time) trainers get next week's classes + last week's attendance; admins get institution totals. Catches up if the server was down.
import { autoUi } from '../../../core/kit.js';
const DEF = { cron: '0 7 * * 1', catchUpHours: 12 };
export default {
  id: 'weekly-digest',
  order: 119.8,
  group: 'autopilot',
  codes: {
    'B3-029': [
      'B',
      'Weekly digest: next-week schedule and last-week attendance per trainer, totals for admins, cron-driven with catch-up',
    ],
  },
  ui: {
    ...autoUi('weekly-digest', {
      title: 'Weekly digest',
      summary:
        'Built from sessions and attendance only (no estimates). Uses the cron engine; a missed run is sent within the catch-up window; each recipient gets one per week.',
      def: DEF,
      labels: { cron: 'Cron (Nairobi)', catchUpHours: 'Catch-up window (h)' },
      rows: 'preview',
      cols: [
        { key: 'name', label: 'Recipient' },
        { key: 'body', label: 'Digest text' },
      ],
    }),
  },
  init(ctx) {
    const { tz } = ctx.kit;
    const build = (u, now) => {
      const wk = 7 * 86400000;
      if (u.role === 'trainer') {
        const mine = ctx.kit.sessionsWhere(s => ctx.kit.staffIdsOf(s).includes(u.id));
        const next = mine.filter(
            s => s.plannedStart >= now && s.plannedStart < now + wk && s.status !== 'cancelled',
          ),
          last = mine.filter(s => s.status === 'ended' && s.actualEnd >= now - wk);
        const rows = last.flatMap(s => ctx.kit.attendanceOf(s.id));
        const pres = rows.filter(a => ['present', 'late'].includes(ctx.kit.statusOf(a))).length;
        return `Next 7 days: ${next.length} class(es)${next.length ? ' — first: ' + ctx.kit.cls(next.sort((a, b) => a.plannedStart - b.plannedStart)[0]).title : ''}. Last 7 days: ${last.length} class(es) taught, attendance ${rows.length ? Math.round((100 * pres) / rows.length) + '%' : 'n/a'}.`;
      }
      const all = ctx.kit.sessionsWhere(() => true);
      return `Next 7 days: ${all.filter(s => s.plannedStart >= now && s.plannedStart < now + wk && s.status !== 'cancelled').length} class(es) scheduled. Last 7 days: ${all.filter(s => s.status === 'ended' && s.actualEnd >= now - wk).length} held, ${all.filter(s => s.status === 'cancelled' && s.plannedStart >= now - wk && s.plannedStart < now).length} cancelled.`;
    };
    const recips = () => ctx.db.t('users').where(u => u.active && ['trainer', 'admin'].includes(u.role));
    ctx.kit.auto('weekly-digest', DEF, {
      title: 'Weekly digest',
      every: [
        600000,
        c => {
          const now = Date.now(),
            last = ctx.b3.cron?.prev(c.cron, now);
          if (!last || now - last > c.catchUpHours * 3600000) return { skipped: 'not in window' };
          const wkKey = tz.weekKey(last);
          let n = 0;
          for (const u of recips())
            n += ctx.notify([u.id], {
              type: 'digest.weekly',
              title: 'Your week at MAU Business College',
              body: build(u, last),
              dedupeKey: `dig:${wkKey}:${u.id}`,
            }).length;
          return { week: wkKey, sent: n };
        },
      ],
      extra: () => ({
        preview: recips()
          .slice(0, 30)
          .map(u => ({ name: u.name, body: build(u, Date.now()) })),
      }),
    });
  },
};
