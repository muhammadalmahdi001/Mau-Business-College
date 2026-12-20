// B5-105: autonomous: remembers each cohort's membership, records who joined or left between runs and alerts when an unusually large share changes at once (a likely sync fault).
import { autoUi } from '../../../core/kit.js';
const DEF = { alertPct: 25, minChanges: 5 };
export default {
  id: 'cohort-roster-change-log',
  order: 483,
  group: 'integration3',
  codes: { 'B5-105': ['B', 'Cohort roster change log with mass-change alert'] },
  ui: autoUi('cohort-roster-change-log', {
    title: 'Cohort roster change log',
    summary:
      'Every 15 minutes the portal roster of each cohort is compared with the previous snapshot. Joiners and leavers are written to a log. If at least the minimum number of people and the alert share of the roster change in one step, an alert is raised — real enrolments rarely move a quarter of a cohort at once; a broken sync does.',
    def: DEF,
    labels: { alertPct: 'Alert when % of roster changed', minChanges: 'Minimum changes' },
    rows: 'recent',
    cols: [
      { key: 'cohortId', label: 'Cohort' },
      { key: 'change', label: 'Change' },
      { key: 'name', label: 'Person' },
      { key: 'at', label: 'When', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const L = () => ctx.db.t('b5_roster_changes');
    const K = c => 'b5roster:' + c;
    const run = c => {
      let changes = 0;
      const kvT = ctx.db.t('kv');
      for (const co of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(k => k.cohortId),
      )) {
        const now = ctx.kit.cohortUserIds(co).sort();
        const prev = kvT.get(K(co))?.v;
        if (prev) {
          const p = new Set(prev),
            n = new Set(now);
          const joined = now.filter(u => !p.has(u)),
            left = prev.filter(u => !n.has(u));
          const ch = joined.length + left.length;
          for (const u of joined) L().insert({ cohortId: co, userId: u, change: 'joined' });
          for (const u of left) L().insert({ cohortId: co, userId: u, change: 'left' });
          changes += ch;
          const base = Math.max(1, prev.length);
          if (ch >= c.minChanges && (100 * ch) / base >= c.alertPct)
            ctx.kit.alert({
              kind: 'roster.mass_change',
              severity: 'warn',
              key: `b5roster:${co}:${Math.floor(Date.now() / 3600000)}`,
              ttlMs: 3600000,
              text: `${co}: ${joined.length} joined and ${left.length} left in one step (${Math.round((100 * ch) / base)}% of ${base}). Check the portal sync.`,
            });
        }
        kvT.get(K(co)) ? kvT.update(K(co), { v: now }) : kvT.insert({ id: K(co), v: now });
      }
      return { changes };
    };
    ctx.kit.auto('cohort-roster-change-log', DEF, {
      ranges: { alertPct: '1..100', minChanges: '1..1000' },
      title: 'Cohort roster change log',
      every: [900000, run],
      extra: r => ({
        recent: L()
          .all()
          .sort((a, b) => b.createdAt - a.createdAt)
          .filter(x => ctx.kit.canSeeCohort(r.user, x.cohortId))
          .slice(0, 30)
          .map(x => ({
            cohortId: x.cohortId,
            change: x.change,
            name: ctx.kit.userName(x.userId),
            at: x.createdAt,
          })),
      }),
    });
  },
};
