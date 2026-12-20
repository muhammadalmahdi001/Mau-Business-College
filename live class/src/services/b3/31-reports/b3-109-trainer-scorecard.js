// B3-109: per-trainer scorecard from recorded data: classes taught, punctuality, attendance rate of their classes, feedback averages, quiz average, substitutions needed.
export default {
  id: 'trainer-scorecard',
  order: 170.6,
  group: 'reports',
  codes: {
    'B3-109': [
      'B',
      'Trainer scorecard: classes, punctuality, attendance, feedback, quiz average, substitutions',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Trainer scorecard',
    summary:
      'Trainers see only their own card; admins see everyone. Each figure is computed from ended classes in the window; a figure with no data shows "-" rather than zero. Feedback is anonymous-aggregated: it needs at least 3 responses to be shown.',
    actions: [
      {
        id: 'run',
        label: 'Scorecard',
        method: 'GET',
        path: '/api/v1/b3/reports/trainer-scorecard',
        fields: [{ name: 'days', label: 'Window (days)', type: 'number', default: 90, optional: true }],
        auto: true,
        render: {
          type: 'table',
          rows: 'cards',
          cols: [
            { key: 'name', label: 'Trainer' },
            { key: 'classes', label: 'Classes' },
            { key: 'onTimePct', label: 'Started on time %' },
            { key: 'attendancePct', label: 'Attendance %' },
            { key: 'clarity', label: 'Clarity' },
            { key: 'pace', label: 'Pace' },
            { key: 'quizAvg', label: 'Quiz avg %' },
            { key: 'subs', label: 'Substituted' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route(
      'GET',
      '/api/v1/b3/reports/trainer-scorecard',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { days: 'int:7..730?' });
        const since = Date.now() - (b.days ?? 90) * 86400000;
        const by = new Map();
        for (const s of ctx.kit.endedSessions({ since })) {
          const lead = ctx.kit.cls(s)?.leadId;
          if (!lead || (r.user.role !== 'admin' && lead !== r.user.id)) continue;
          (by.get(lead) || by.set(lead, []).get(lead)).push(s);
        }
        const cards = [...by.entries()].map(([id, list]) => {
          const started = list.filter(s => s.actualStart),
            onTime = started.filter(s => s.actualStart - s.plannedStart <= 5 * 60000).length;
          let att = 0,
            cnt = 0,
            fb = [],
            q = [];
          for (const s of list) {
            for (const a of ctx.kit.attendanceOf(s.id)) {
              const st = ctx.kit.statusOf(a);
              if (ctx.kit.ATTENDED.includes(st)) {
                att++;
                cnt++;
              } else if (st === 'absent') cnt++;
            }
            fb.push(...ctx.db.t('feedback').where(x => x.sessionId === s.id));
            for (const a of ctx.db
              .t('quiz_attempts')
              .where(x => x.sessionId === s.id && x.submittedAt && x.max))
              q.push((a.score / a.max) * 100);
          }
          const m = k =>
            fb.length >= 3 ? S.round(S.mean(fb.map(x => x[k]).filter(Number.isFinite)), 2) : '-';
          return {
            userId: id,
            name: ctx.kit.userName(id),
            classes: list.length,
            onTimePct: started.length ? S.round((100 * onTime) / started.length, 0) : '-',
            attendancePct: cnt ? S.round((100 * att) / cnt, 1) : '-',
            clarity: m('clarity'),
            pace: m('pace'),
            quizAvg: q.length ? S.round(S.mean(q), 1) : '-',
            subs: list.filter(s => s.substituteLeadId).length,
          };
        });
        return { cards: cards.sort((a, c) => c.classes - a.classes) };
      },
    );
  },
};
