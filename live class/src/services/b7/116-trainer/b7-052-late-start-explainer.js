// B7-052: why did a class start late — the lead opened it late, or the lead was ready and waited? — from the recorded state changes.
import { svc, get, tbl, kv, F, round } from '../../../lib/b7.js';
export const explain = (ctx, s) => {
  const H = ctx.db
    .t('sm_history')
    .where(h => h.sessionId === s.id)
    .sort((a, b) => a.ts - b.ts);
  const opened = H.find(h => h.to === 'open')?.ts ?? null;
  const live = H.find(h => h.to === 'live')?.ts ?? s.actualStart ?? null;
  if (!live) return { sessionId: s.id, reason: 'never_started', text: 'The class never went live.' };
  const delay = Math.round((live - s.plannedStart) / 60000);
  const leadLate = opened ? Math.round((opened - s.plannedStart) / 60000) : null;
  const waited = opened ? Math.round((live - opened) / 60000) : null;
  let reason, text;
  if (delay <= 2) {
    reason = 'on_time';
    text = 'Started within 2 minutes of the plan.';
  } else if (leadLate !== null && leadLate > 2) {
    reason = 'lead_opened_late';
    text = `The room was opened ${leadLate} min after the planned start; going live took ${waited} more min.`;
  } else if (waited !== null && waited > 2) {
    reason = 'lead_waited_to_start';
    text = `The room was open on time but going live took ${waited} min (waiting for students or setup).`;
  } else {
    reason = 'small_delay';
    text = `Started ${delay} min late without a single clear cause.`;
  }
  return {
    sessionId: s.id,
    plannedStart: s.plannedStart,
    openedAt: opened,
    liveAt: live,
    delayMin: delay,
    leadLateMin: leadLate,
    waitedMin: waited,
    reason,
    text,
  };
};
export default svc({
  id: 'late-start-explainer',
  code: 'B7-052',
  group: 'trainer7',
  order: 873,
  who: ['trainer', 'admin'],
  name: 'Late-start explainer: whether the lead opened late or waited to go live, from recorded state changes',
  summary:
    'Uses the state-change history (open = staff entered, live = class started). A start within 2 minutes is on time; otherwise the delay is split into “room opened late” and “open but not started”. The cohort view counts reasons across ended classes so a pattern shows up.',
  actions: [
    get('One class', '/api/v1/b7/trainer/late-start', kv('result'), {
      fields: [{ name: 'sid', label: 'Class', ref: 'sessions', optional: false }],
    }),
    get(
      'Cohort pattern',
      '/api/v1/b7/trainer/late-start-pattern',
      tbl('rows', 'reason|Reason', 'classes|Classes', 'avgDelayMin|Average delay (min)'),
      { auto: false, fields: [F.cohort({ optional: false })] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/trainer/late-start', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const s = ctx.db.t('sessions').get(r.query.sid);
      if (!s) throw new ctx.HttpError(404, 'session_not_found');
      ctx.kit.needCohort(r, ctx.kit.cls(s).cohortId);
      return { result: explain(ctx, s) };
    });
    ctx.route(
      'GET',
      '/api/v1/b7/trainer/late-start-pattern',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const cohortId = r.query.cohortId;
        if (!cohortId) throw new ctx.HttpError(400, 'cohortId_required');
        ctx.kit.needCohort(r, cohortId);
        const g = new Map();
        for (const s of ctx.kit.endedSessions({ cohortId })) {
          const e = explain(ctx, s);
          if (e.reason === 'never_started') continue;
          const x = g.get(e.reason) || { reason: e.reason, classes: 0, sum: 0 };
          x.classes++;
          x.sum += e.delayMin;
          g.set(e.reason, x);
        }
        return {
          rows: [...g.values()]
            .map(x => ({ reason: x.reason, classes: x.classes, avgDelayMin: round(x.sum / x.classes, 1) }))
            .sort((a, b) => b.classes - a.classes),
        };
      },
    );
  },
});
