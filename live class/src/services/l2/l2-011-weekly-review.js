// L2-011: the learner's own weekly review and goals. The review counts what the server knows (classes
// attended and minutes in class, quizzes sent and their average, notes written); study time kept on the device is
// added by the browser. Goals are the learner's own targets and are private to them.
import { learnerService, sessionsOfUser } from '../../lib/l2.js';

const GOAL_LIMITS = { studyMinutes: [0, 5000], classes: [0, 30], notes: [0, 50] };

// Offset of a zone from UTC, in minutes, at an instant.
function offsetFor(zone, ts) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(ts))
      .filter(x => x.type !== 'literal')
      .map(x => [x.type, +x.value]),
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return Math.round((asUtc - Math.floor(ts / 1000) * 1000) / 60000);
}

// Monday 00:00 to the next Monday 00:00 in the college's zone, around the instant `ts`.
export function weekBounds(ts, zone = 'Africa/Nairobi') {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
    })
      .formatToParts(new Date(ts))
      .map(x => [x.type, x.value]),
  );
  const back = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday);
  const midnight = daysBack => {
    const naive = Date.UTC(+p.year, +p.month - 1, +p.day - daysBack);
    const first = naive - offsetFor(zone, naive) * 60000;
    return naive - offsetFor(zone, first) * 60000;
  };
  return { start: midnight(back), end: midnight(back - 7) };
}

export function cleanGoals(ctx, input) {
  const out = {};
  for (const [k, v] of Object.entries(input || {})) {
    if (!(k in GOAL_LIMITS)) throw new ctx.HttpError(400, 'invalid_goal', { key: k });
    const [lo, hi] = GOAL_LIMITS[k];
    if (v === null) {
      out[k] = null;
      continue;
    }
    if (!Number.isInteger(v) || v < lo || v > hi)
      throw new ctx.HttpError(400, 'invalid_goal', { key: k, min: lo, max: hi });
    out[k] = v;
  }
  return out;
}

export function buildWeek(ctx, T, user, at = Date.now()) {
  const { start, end } = weekBounds(at);
  const views = sessionsOfUser(ctx, user).filter(s => s.plannedStart >= start && s.plannedStart < end);
  const ids = new Set(views.map(s => s.id));
  const att = ctx.db.t('attendance').where(a => a.userId === user.id && ids.has(a.sessionId));
  const attended = att.filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)));
  const attempts = ctx.db
    .t('quiz_attempts')
    .where(a => a.userId === user.id && a.submittedAt >= start && a.submittedAt < end);
  const scored = attempts.filter(a => a.max);
  const notes = T('notes').where(n => n.userId === user.id && n.updatedAt >= start && n.updatedAt < end);
  const goals = T('goals').find(g => g.userId === user.id)?.goals || {};
  const wordCount = t => (String(t).match(/[\p{L}\p{N}'-]+/gu) || []).length;
  return {
    weekStart: start,
    weekEnd: end,
    classes: {
      scheduled: views.filter(s => s.status !== 'cancelled').length,
      attended: attended.length,
      minutes: att.reduce((s, a) => s + Math.round((a.computed?.attendedMs || 0) / 60000), 0),
      list: views.map(s => {
        const row = att.find(a => a.sessionId === s.id);
        return {
          id: s.id,
          title: s.title,
          at: s.plannedStart,
          status: s.status,
          mine: row ? ctx.kit.statusOf(row) || null : null,
        };
      }),
    },
    quizzes: {
      taken: attempts.length,
      average: scored.length
        ? Math.round((1000 * scored.reduce((s, a) => s + a.score / a.max, 0)) / scored.length) / 10
        : null,
    },
    notes: { edited: notes.length, words: notes.reduce((s, n) => s + wordCount(n.text), 0) },
    goals: { studyMinutes: null, classes: null, notes: null, ...goals },
  };
}

export default learnerService({
  id: 'l2-weekly-review',
  code: 'L2-011',
  order: 7011,
  text: "Weekly review (classes, minutes, quizzes, notes for one week) and the learner's private weekly goals",
  routes(ctx, T) {
    ctx.route('GET', '/api/v1/learner/goals', { need: 'any', roles: ['student'] }, r => {
      const row = T('goals').find(g => g.userId === r.user.id);
      return {
        goals: { studyMinutes: null, classes: null, notes: null, ...(row?.goals || {}) },
        limits: GOAL_LIMITS,
      };
    });

    ctx.route('PUT', '/api/v1/learner/goals', { need: 'any', roles: ['student'] }, r => {
      const patch = cleanGoals(ctx, r.body?.goals);
      const row = T('goals').find(g => g.userId === r.user.id);
      const next = { ...(row?.goals || {}), ...patch };
      if (row) T('goals').update(row.id, { goals: next, updatedAt: Date.now() });
      else T('goals').insert({ userId: r.user.id, goals: next, updatedAt: Date.now() });
      return { goals: { studyMinutes: null, classes: null, notes: null, ...next } };
    });

    ctx.route('GET', '/api/v1/learner/week', { need: 'any', roles: ['student'] }, r =>
      buildWeek(ctx, T, r.user, Number.isFinite(+r.query.at) && +r.query.at > 0 ? +r.query.at : Date.now()),
    );
  },
});
