// B3-114: end-of-term summary for admins: classes per cohort, total teaching hours delivered versus planned, cancellations, attendance and recordings, one row per cohort.
export default {
  id: 'term-summary',
  order: 171.1,
  group: 'reports',
  codes: {
    'B3-114': [
      'B',
      'Term summary: per-cohort hours delivered vs planned, cancellations, attendance, recordings',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Term summary',
    summary:
      'Pick a date range. Hours delivered = actual start→end of ended classes; planned = scheduled length of all non-cancelled classes in the range. Cancelled classes are counted separately.',
    actions: [
      {
        id: 'run',
        label: 'Summarise',
        method: 'GET',
        path: '/api/v1/b3/reports/term-summary',
        fields: [
          { name: 'from', label: 'From', type: 'date' },
          { name: 'to', label: 'To', type: 'date' },
        ],
        render: {
          type: 'table',
          rows: 'cohorts',
          cols: [
            { key: 'cohortId', label: 'Cohort' },
            { key: 'held', label: 'Held' },
            { key: 'cancelled', label: 'Cancelled' },
            { key: 'hoursDelivered', label: 'Hours delivered' },
            { key: 'hoursPlanned', label: 'Hours planned' },
            { key: 'deliveryPct', label: 'Delivery %' },
            { key: 'attendancePct', label: 'Attendance %' },
            { key: 'recordings', label: 'Recordings' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/b3/reports/term-summary', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { from: 'str:8..30', to: 'str:8..30' });
      const f = Date.parse(b.from),
        t = Date.parse(b.to) + 86400000;
      if (!Number.isFinite(f) || !Number.isFinite(t) || t <= f) throw new ctx.HttpError(400, 'bad_range');
      const by = new Map();
      for (const s of ctx.kit.sessionsWhere((x, c) => x.plannedStart >= f && x.plannedStart < t)) {
        const k = ctx.kit.cls(s).cohortId;
        const e = by.get(k) || {
          cohortId: k,
          held: 0,
          cancelled: 0,
          del: 0,
          plan: 0,
          att: 0,
          cnt: 0,
          rec: 0,
        };
        if (s.status === 'cancelled') {
          e.cancelled++;
          by.set(k, e);
          continue;
        }
        e.plan += (s.plannedEnd - s.plannedStart) / 3600000;
        if (['ended', 'archived'].includes(s.status)) {
          e.held++;
          e.del += ((s.actualEnd || s.plannedEnd) - (s.actualStart || s.plannedStart)) / 3600000;
          for (const a of ctx.kit.attendanceOf(s.id)) {
            const st = ctx.kit.statusOf(a);
            if (ctx.kit.ATTENDED.includes(st)) {
              e.att++;
              e.cnt++;
            } else if (st === 'absent') e.cnt++;
          }
          e.rec += ctx.db.t('recordings').count(x => x.sessionId === s.id && x.state === 'complete');
        }
        by.set(k, e);
      }
      return {
        cohorts: [...by.values()].map(e => ({
          cohortId: e.cohortId,
          held: e.held,
          cancelled: e.cancelled,
          hoursDelivered: S.round(e.del, 1),
          hoursPlanned: S.round(e.plan, 1),
          deliveryPct: e.plan ? S.round((100 * e.del) / e.plan, 0) : null,
          attendancePct: e.cnt ? S.round((100 * e.att) / e.cnt, 1) : null,
          recordings: e.rec,
        })),
      };
    });
  },
};
