// Pure + ctx-bound helpers shared by the attendance / engagement / assessment batch-3 services. Not a feature (no routes).
import { stats } from '../core/kit.js';

export const ATTENDED = new Set(['present', 'late', 'left_early']);
export const statusOf = (ctx, a) => ctx.kit.statusOf(a);
export const lateMin = (a, s) =>
  a.computed?.firstAdmittedAt
    ? Math.max(0, (a.computed.firstAdmittedAt - (s.actualStart || s.plannedStart)) / 60000)
    : null;
export const toDay = ts => new Date(ts).toISOString().slice(0, 10);

/** Classes the user may analyse (admin: all; trainer: lead/co/assessor). Students get none: they use their own /me style routes. */
export function classesFor(ctx, user, { cohortId, classId } = {}) {
  return ctx.db
    .t('classes')
    .where(
      c =>
        (!cohortId || c.cohortId === cohortId) &&
        (!classId || c.id === classId) &&
        (user.role === 'admin' ||
          c.leadId === user.id ||
          c.coIds.includes(user.id) ||
          c.assessorIds.includes(user.id)),
    );
}
/** Decide what a request may see. Students: only themselves. Staff: their classes (403 when a named cohort/class is not theirs). */
export function scopeOf(ctx, r, { cohortId, classId } = {}) {
  if (r.user.role === 'student') return { self: r.user.id, classes: null, classIds: null };
  if (!['trainer', 'admin'].includes(r.user.role)) throw new ctx.HttpError(403, 'forbidden');
  const classes = classesFor(ctx, r.user, { cohortId, classId });
  if ((cohortId || classId) && !classes.length) throw new ctx.HttpError(403, 'not_your_class');
  return { self: null, classes, classIds: new Set(classes.map(c => c.id)) };
}
/** Attendance rows joined to their session, ordered by time. status = effective status (official if any). */
export function attRows(ctx, { classIds, userId, since, until } = {}) {
  const out = [];
  for (const a of ctx.db.t('attendance').all()) {
    if (userId && a.userId !== userId) continue;
    const s = ctx.db.t('sessions').get(a.sessionId);
    if (!s) continue;
    if (classIds && !classIds.has(s.classId)) continue;
    const t = s.actualStart || s.plannedStart;
    if ((since && t < since) || (until && t > until)) continue;
    out.push({
      a,
      s,
      t,
      userId: a.userId,
      status: statusOf(ctx, a),
      late: lateMin(a, s),
      provisional: a.state !== 'final',
    });
  }
  return out.sort((x, y) => x.t - y.t);
}
export const groupBy = (rows, f) => {
  const m = new Map();
  for (const r of rows) {
    const k = f(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
};
/** attended / (attended + absent). Excused and pending_review are left out of the denominator (stated in every response). */
export function rate(rows) {
  let att = 0,
    abs = 0,
    exc = 0,
    pend = 0;
  for (const r of rows) {
    if (ATTENDED.has(r.status)) att++;
    else if (r.status === 'absent') abs++;
    else if (r.status === 'excused') exc++;
    else pend++;
  }
  return {
    attended: att,
    absent: abs,
    excused: exc,
    pending: pend,
    counted: att + abs,
    rate: att + abs ? att / (att + abs) : null,
  };
}
export const RATE_NOTE =
  'Rate = attended (present, late, left early) ÷ (attended + absent). Excused and pending-review records are excluded.';
export const nameOf = (ctx, id) => ctx.db.t('users').get(id)?.name || id;
export const needStudentName = (ctx, id) => {
  const u = ctx.db.t('users').get(id);
  return u ? `${u.name}` : id;
};

// ---------- engagement ----------
export const WEIGHTS = { chat: 1, polls: 2, quiz: 3, hands: 1.5, reactions: 0.3, questions: 2 };
export const CAPS = { chat: 8, hands: 3, reactions: 10, questions: 2 };
export function admittedStudents(ctx, sid) {
  const ids = new Set(
    ctx.db
      .t('mevents')
      .where(e => e.sessionId === sid && e.type === 'admitted')
      .map(e => e.userId),
  );
  return [...ids].filter(u => ctx.db.t('users').get(u)?.role === 'student');
}
/** Per-student engagement for one session. Components with no opportunity (no polls run, no quiz) are left out and the weights renormalised. */
export function sessionEngagement(ctx, session, weights = WEIGHTS) {
  const sid = session.id,
    T = n => ctx.db.t(n);
  const students = admittedStudents(ctx, sid);
  const chat = T('chat').where(m => m.sessionId === sid && m.kind === 'msg' && !m.deleted);
  const polls = T('polls').where(p => p.sessionId === sid && p.status !== 'draft' && !p.anonymous);
  const pollIds = new Set(polls.map(p => p.id));
  const resp = T('poll_responses').where(x => pollIds.has(x.pollId) && x.userId);
  const quizzes = T('quizzes').where(q => q.sessionId === sid && q.status !== 'draft');
  const qids = new Set(quizzes.map(q => q.id));
  const attempts = T('quiz_attempts').where(a => qids.has(a.quizId) && a.submittedAt);
  const sig = T('b3_signals').where(x => x.sessionId === sid);
  const qs = T('questions').where(q => q.sessionId === sid);
  const out = new Map();
  for (const u of students) {
    const raw = {
      chat: chat.filter(m => m.userId === u).length,
      polls: resp.filter(x => x.userId === u).length,
      quiz: attempts.filter(a => a.userId === u).length,
      hands: sig.filter(x => x.userId === u && x.kind === 'hand').length,
      reactions: sig.filter(x => x.userId === u && x.kind === 'reaction').length,
      questions: qs.filter(q => q.userId === u).length,
    };
    const comp = {
      chat: Math.min(1, raw.chat / CAPS.chat),
      hands: Math.min(1, raw.hands / CAPS.hands),
      reactions: Math.min(1, raw.reactions / CAPS.reactions),
      questions: Math.min(1, raw.questions / CAPS.questions),
    };
    if (polls.length) comp.polls = Math.min(1, raw.polls / polls.length);
    if (quizzes.length) comp.quiz = Math.min(1, raw.quiz / quizzes.length);
    let wsum = 0,
      acc = 0;
    const parts = {};
    for (const [k, v] of Object.entries(comp)) {
      wsum += weights[k];
      acc += weights[k] * v;
      parts[k] = { raw: raw[k], value: stats.round(v, 3), weight: weights[k] };
    }
    out.set(u, { userId: u, score: stats.round((100 * acc) / wsum, 1), raw, parts });
  }
  return out;
}

// ---------- assessment data ----------
const pct = (a, b) => (b ? (100 * a) / b : null);
/** Normalised "tests": each submitted quiz is one test; the graded, non-anonymous polls of a session form one test. Item scores are binary (full points or not). */
export function testsFor(ctx, { sessionIds, quizId, includePolls = true }) {
  const T = n => ctx.db.t(n);
  const tests = [];
  for (const q of T('quizzes').all()) {
    if (
      (quizId && q.id !== quizId) ||
      (!quizId && sessionIds && !sessionIds.has(q.sessionId)) ||
      q.status === 'draft'
    )
      continue;
    const at = T('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt);
    const items = q.questions.map(x => ({
      id: q.id + ':' + x.id,
      text: x.text,
      type: x.type,
      options: x.options,
      correct: x.correct.map(String),
      points: x.points,
    }));
    const ex = at.map(a => {
      const resp = {},
        score = {};
      for (const x of q.questions) {
        const ans = [].concat(a.answers?.[x.id] ?? []).map(String);
        resp[q.id + ':' + x.id] = ans.length ? ans : null;
        score[q.id + ':' + x.id] =
          ans.length && ans.slice().sort().join('|') === x.correct.map(String).sort().join('|')
            ? x.points
            : 0;
      }
      return {
        userId: a.userId,
        resp,
        score,
        startedAt: a.startedAt,
        submittedAt: a.submittedAt,
        auto: !!a.auto,
      };
    });
    tests.push({
      kind: 'quiz',
      id: q.id,
      title: q.title,
      sessionId: q.sessionId,
      items,
      examinees: ex,
      quiz: q,
    });
  }
  if (includePolls && !quizId) {
    const bySess = groupBy(
      T('polls').where(
        p =>
          (!sessionIds || sessionIds.has(p.sessionId)) &&
          p.status === 'closed' &&
          p.correct?.length &&
          ['single', 'multiple', 'truefalse'].includes(p.type) &&
          !p.anonymous,
      ),
      p => p.sessionId,
    );
    for (const [sid, ps] of bySess) {
      const items = ps.map(p => ({
        id: p.id,
        text: p.title,
        type: p.type,
        options: p.options,
        correct: p.correct.map(String),
        points: p.points || 1,
      }));
      const ex = new Map();
      for (const p of ps)
        for (const x of T('poll_responses').where(x => x.pollId === p.id && x.userId)) {
          const e = ex.get(x.userId) || { userId: x.userId, resp: {}, score: {}, submittedAt: x.submittedAt };
          e.resp[p.id] = x.choices?.length ? x.choices.map(String) : null;
          e.score[p.id] = x.score && x.score >= (p.points || 1) ? p.points || 1 : 0;
          ex.set(x.userId, e);
        }
      for (const e of ex.values())
        for (const it of items)
          if (!(it.id in e.resp)) {
            e.resp[it.id] = null;
            e.score[it.id] = 0;
          } // unanswered = wrong
      if (ex.size)
        tests.push({
          kind: 'polls',
          id: 'polls:' + sid,
          title: 'Graded polls',
          sessionId: sid,
          items,
          examinees: [...ex.values()],
        });
    }
  }
  for (const t of tests)
    for (const e of t.examinees) {
      e.total = stats.sum(t.items.map(i => e.score[i.id] ?? 0));
      e.max = stats.sum(t.items.map(i => i.points));
      e.pct = pct(e.total, e.max);
    }
  return tests;
}
export const sessionIdsOf = (ctx, classIds) =>
  new Set(
    ctx.db
      .t('sessions')
      .where(s => classIds.has(s.classId))
      .map(s => s.id),
  );
/** Teaching staff of a session may analyse its assessments; returns the session ids the caller can see for class/cohort scopes. */
export function assessScope(ctx, r, { classId, cohortId, sid }) {
  if (sid) return new Set([sid]);
  const sc = scopeOf(ctx, r, { classId, cohortId });
  if (sc.self) throw new ctx.HttpError(403, 'staff_only');
  return sessionIdsOf(ctx, sc.classIds);
}

// ---------- outcome mastery ----------
/** Explicit outcome links: table b3_outcome_links {classId, kind:'quiz'|'poll', refId, questionId?, outcomeIndex}. Nothing is inferred from text. */
export function masteryMatrix(ctx, classId) {
  const cls = ctx.db.t('classes').get(classId);
  const links = ctx.db.t('b3_outcome_links').where(l => l.classId === classId);
  const sids = new Set(
    ctx.db
      .t('sessions')
      .where(s => s.classId === classId)
      .map(s => s.id),
  );
  const tests = testsFor(ctx, { sessionIds: sids, includePolls: true });
  const perOutcome = cls.outcomes.map((text, i) => ({ index: i, text, itemsLinked: 0, students: new Map() }));
  for (const l of links) {
    const o = perOutcome[l.outcomeIndex];
    if (!o) continue;
    for (const t of tests)
      for (const it of t.items) {
        const key =
          t.kind === 'quiz'
            ? l.kind === 'quiz' && l.refId === t.id && (!l.questionId || it.id === t.id + ':' + l.questionId)
            : l.kind === 'poll' && l.refId === it.id;
        if (!key) continue;
        o.itemsLinked++;
        for (const e of t.examinees) {
          const m = o.students.get(e.userId) || { earned: 0, possible: 0 };
          m.earned += e.score[it.id] || 0;
          m.possible += it.points;
          o.students.set(e.userId, m);
        }
      }
  }
  return {
    cls,
    outcomes: perOutcome.map(o => ({
      index: o.index,
      text: o.text,
      itemsLinked: o.itemsLinked,
      students: [...o.students].map(([userId, m]) => ({
        userId,
        earned: m.earned,
        possible: m.possible,
        mastery: stats.round(pct(m.earned, m.possible), 1),
      })),
    })),
  };
}
