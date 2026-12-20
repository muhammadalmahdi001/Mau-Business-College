// B3-030: nightly audit of the timetable itself: inactive/missing leads, room/trainer/student clashes, cohorts with nothing scheduled, classes the portal timetable does not confirm.
import { autoUi } from '../../../core/kit.js';
const DEF = { cron: '30 2 * * *', horizonDays: 14, catchUpHours: 6 };
export default {
  id: 'timetable-health-audit',
  order: 119.9,
  group: 'autopilot',
  codes: {
    'B3-030': [
      'B',
      'Timetable health audit: lead problems, clashes, empty cohorts, unconfirmed timetable refs',
    ],
  },
  ui: autoUi('timetable-health-audit', {
    title: 'Timetable health audit',
    summary:
      'Scans upcoming sessions and raises one alert per finding type with the affected classes listed. Run on demand from the status action.',
    def: DEF,
    labels: { cron: 'Cron (Nairobi)', horizonDays: 'Look ahead (days)', catchUpHours: 'Catch-up window (h)' },
    rows: 'findings',
    cols: [
      { key: 'kind', label: 'Finding' },
      { key: 'count', label: 'Count' },
      { key: 'examples', label: 'Examples', fmt: 'json' },
    ],
  }),
  init(ctx) {
    const audit = c => {
      const now = Date.now(),
        end = now + c.horizonDays * 86400000;
      const up = ctx.kit.sessionsWhere(
        s => ['scheduled', 'open'].includes(s.status) && s.plannedEnd > now && s.plannedStart < end,
      );
      const f = {};
      const add = (k, s, d) => {
        (f[k] ??= []).push(d || ctx.kit.cls(s).title);
      };
      for (const s of up) {
        const cls = ctx.kit.cls(s),
          lead = ctx.kit.user(ctx.kit.leadIdOf(s));
        if (!lead || !lead.active) add('lead_inactive_or_missing', s);
        else if (!ctx.portal.trainerAssigned(lead.externalId, cls.cohortId))
          add('lead_not_assigned_to_cohort', s);
        for (const x of ctx.conflicts.find({
          leadId: ctx.kit.leadIdOf(s),
          coIds: cls.coIds,
          cohortId: cls.cohortId,
          roomId: cls.roomId,
          start: s.plannedStart,
          end: s.plannedEnd,
          exclude: s.id,
        }))
          if (x.kind !== 'holiday') add('clash_' + x.kind, s, `${cls.title} vs ${x.title}`);
        if (!ctx.portal.timetableConfirms(cls.timetableRef)) add('timetable_unconfirmed', s);
        if (ctx.b3.holidays?.isHoliday(s.plannedStart))
          add('on_public_holiday', s, `${cls.title} (${ctx.b3.holidays.isHoliday(s.plannedStart).name})`);
      }
      const have = new Set(up.map(s => ctx.kit.cls(s).cohortId));
      for (const cid of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(x => x.cohortId),
      ))
        if (!have.has(cid)) add('cohort_nothing_scheduled', null, cid);
      return Object.entries(f).map(([kind, list]) => ({
        kind,
        count: list.length,
        examples: [...new Set(list)].slice(0, 5),
      }));
    };
    ctx.kit.auto('timetable-health-audit', DEF, {
      ranges: { horizonDays: '1..120', catchUpHours: '1..48' },
      title: 'Timetable health audit',
      every: [
        900000,
        c => {
          const now = Date.now(),
            last = ctx.b3.cron?.prev(c.cron, now);
          if (!last || now - last > c.catchUpHours * 3600000) return { skipped: 'not in window' };
          const key = ctx.kit.tz.dayKey(last);
          const findings = audit(c);
          let n = 0;
          for (const f of findings) {
            const al = ctx.kit.alert({
              kind: 'timetable.' + f.kind,
              key: `tta:${key}:${f.kind}`,
              severity: f.kind.startsWith('clash') || f.kind.startsWith('lead') ? 'warn' : 'info',
              audience: 'admins',
              ttlMs: 20 * 3600000,
              text: `${f.count} finding(s): ${f.examples.join('; ')}`,
            });
            if (!al.duplicate) n++;
          }
          return { findings: findings.length, alerts: n };
        },
      ],
      extra: (r, c) => ({ findings: r.user.role === 'admin' ? audit(c) : [] }),
    });
  },
};
