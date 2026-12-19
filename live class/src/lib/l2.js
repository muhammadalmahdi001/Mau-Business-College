// Helpers for batch L2 (learner services). Not a feature: no routes here.
// Every L2 service owns exactly one feature code, like the batch 3 to 12 services.

export const l2t = ctx => name => ctx.db.t('l2_' + name);

export function learnerService({ id, code, order, text, routes }) {
  return {
    id,
    order,
    group: 'learner',
    codes: { [code]: ['B', text] },
    init(ctx) {
      routes(ctx, l2t(ctx));
    },
  };
}

export const sessionsOfUser = (ctx, user) => ctx.views.forUser(user);
export const cohortsOfUser = (ctx, user) => ctx.portal.cohortsOf(user.externalId);

// The session as the person is allowed to see it, or a 404 that does not reveal whether it exists.
export function needSessionView(ctx, user, sid) {
  const view = sessionsOfUser(ctx, user).find(s => s.id === sid);
  if (!view) throw new ctx.HttpError(404, 'session_not_found');
  return view;
}

export const eligibilityMin = ctx => ctx.kit.cfg('attendance-eligibility', { minPct: 80 }).get().minPct;

const OPEN_STATES = ['scheduled', 'open', 'live', 'paused'];

// One learner's standing in one cohort: attendance rate, what is still needed, streak, punctuality and a
// per-class history. Uses the same rules as the staff-facing eligibility, streak and punctuality services.
export function standingFor(ctx, user, cohortId) {
  const { kit } = ctx;
  const M = kit.matrix({ cohortId });
  const minPct = eligibilityMin(ctx);
  const rate = M.rate(user.id);
  const remaining = kit.sessionsWhere(
    (s, c) => c.cohortId === cohortId && OPEN_STATES.includes(s.status),
  ).length;
  const total = rate.counted + remaining;
  const needMore = Math.max(0, Math.ceil((minPct / 100) * total - rate.attended));
  const bestPct = total ? Math.round((1000 * (rate.attended + remaining)) / total) / 10 : null;
  let state = 'no data';
  if (rate.pct !== null) {
    if (rate.pct >= minPct && needMore <= 0) state = 'on track';
    else state = needMore > remaining ? 'cannot reach target' : 'at risk';
  }
  let current = 0;
  let longest = 0;
  let onTime = 0;
  const late = [];
  const perClass = [];
  for (const s of M.sessions) {
    const status = M.status(s.id, user.id);
    if (!status) continue;
    const row = M.row(s.id, user.id);
    const cls = kit.cls(s);
    let lateMin = null;
    if (kit.ATTENDED.includes(status)) {
      current += 1;
      longest = Math.max(longest, current);
      lateMin = kit.lateMin(s, row);
      if (lateMin !== null) {
        late.push(lateMin);
        if (lateMin <= (cls.policy?.graceMin ?? 5)) onTime += 1;
      }
    } else if (status === 'absent') current = 0;
    perClass.push({
      sessionId: s.id,
      title: cls.title,
      date: s.actualStart || s.plannedStart,
      status,
      lateMin,
      attendedMin: Math.round((row?.computed?.attendedMs || 0) / 60000),
    });
  }
  return {
    cohortId,
    attended: rate.attended,
    counted: rate.counted,
    pct: rate.pct,
    minPct,
    remaining,
    needMore,
    bestPct,
    state,
    streak: { current, longest },
    punctuality: {
      attended: late.length,
      meanLate: kit.stats.round(kit.stats.mean(late), 1),
      medianLate: kit.stats.round(kit.stats.median(late), 1),
      onTimePct: kit.stats.pct(onTime, late.length),
    },
    perClass,
  };
}

export const attendedSession = (ctx, userId, sessionId) => {
  const row = ctx.db.t('attendance').find(a => a.sessionId === sessionId && a.userId === userId);
  return !!row && ctx.kit.ATTENDED.includes(ctx.kit.statusOf(row));
};
