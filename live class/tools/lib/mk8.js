// Controlled data builders for batch-8 tests (write straight into the store).
export const HOUR = 3600000,
  DAY = 86400000;
export function mkClass(ctx, { cohort = 'C2026-ICT', title = 'T8 class', lead = 'TR001', unit } = {}) {
  const l = ctx.identity.ensure(lead),
    co = ctx.portal.cohort(cohort);
  return ctx.db.t('classes').insert({
    title,
    cohortId: cohort,
    courseId: co.course,
    unitId: unit || co.unit,
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: l.id,
    coIds: [],
    assessorIds: [],
    policy: ctx.classes.sanitizePolicy({}),
  });
}
export function mkSess(ctx, cls, start, end, o = {}) {
  return ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: o.seq || 1,
    plannedStart: start,
    plannedEnd: end,
    actualStart: o.as ?? null,
    actualEnd: o.ae ?? null,
    status: o.status || 'scheduled',
    substituteLeadId: null,
    ...(o.extra || {}),
  });
}
// next UTC-midnight-aligned Nairobi day offset: returns epoch ms for Nairobi local `hh:mm` on day `n` days from a fixed Monday far in the future (2031-03-03, a Monday)
export const MON = Date.UTC(2031, 2, 3) - 3 * HOUR;
export const at = (dayOff, hh, mm = 0) => MON + dayOff * DAY + hh * HOUR + mm * 60000;
export const YEAR = d => Date.UTC(2035 + d, 0, 6, 0) - 3 * HOUR; // Nairobi midnight on a fixed Monday in later years (2035 +d)
export function mkAtt(ctx, sess, ext, status, o = {}) {
  const u = ctx.identity.ensure(ext);
  const first = o.first === undefined ? (status === 'absent' ? null : sess.plannedStart) : o.first;
  const dur = (sess.actualEnd || sess.plannedEnd) - (sess.actualStart || sess.plannedStart);
  return ctx.db.t('attendance').insert({
    sessionId: sess.id,
    userId: u.id,
    computed: {
      userId: u.id,
      firstAdmittedAt: first,
      lastDepartedAt: first ? first + (o.attendedMs ?? dur) : null,
      attendedMs: o.attendedMs ?? (first ? dur : 0),
      technicalGapMs: o.gapMs || 0,
      gaps: o.gaps || 0,
      intervals: [],
      timeline: [],
      multiDevice: o.multi || 0,
      disconnects: 0,
    },
    technicalStatus: status,
    officialStatus: status,
    state: 'final',
  });
}
export const ended = (ctx, cls, start, mins = 60, extra = {}) =>
  ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 1,
    plannedStart: start,
    plannedEnd: start + mins * 60000,
    actualStart: start,
    actualEnd: start + mins * 60000,
    status: 'ended',
    substituteLeadId: null,
    ...extra,
  });
// quiz with `qs` single-answer questions (options o1..o3, correct o1) or custom questions; answers(i, j) -> option id array; returns {s, q, at}
export function mkQuiz(
  ctx,
  cls,
  sess,
  { title = 'T8 quiz', students, answers, questions, qs = 4, secs, scoreFn } = {},
) {
  const questions_ =
    questions ||
    Array.from({ length: qs }, (_, j) => ({
      id: 'q' + (j + 1),
      text: `Question ${j + 1} ${title}`,
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
        { id: 'o3', text: 'C' },
      ],
      correct: ['o1'],
      points: 1,
    }));
  const q = ctx.db.t('quizzes').insert({
    sessionId: sess.id,
    title,
    kind: 'quiz',
    questions: questions_,
    status: 'closed',
    timeLimitSec: null,
    shuffle: false,
    createdBy: cls.leadId,
  });
  const at = students.map((ext, i) => {
    const u = ctx.identity.ensure(ext);
    const ans = {};
    let score = 0;
    questions_.forEach((it, j) => {
      const a = answers(i, j, it);
      ans[it.id] = a;
      if ([...a].sort().join('|') === [...it.correct].sort().join('|')) score += it.points;
    });
    const max = questions_.reduce((s, x) => s + x.points, 0);
    const st = sess.actualStart || sess.plannedStart;
    return ctx.db.t('quiz_attempts').insert({
      quizId: q.id,
      sessionId: sess.id,
      userId: u.id,
      startedAt: st,
      deadline: null,
      answers: ans,
      score,
      max,
      submittedAt: st + (secs ? secs(i) : 600) * 1000,
    });
  });
  return { s: sess, q, at };
}
// A live class (lead + students with active memberships admitted `adm(i)` ms after the start) started `minAgo` minutes ago.
export function mkLive(
  ctx,
  {
    students = ['ST001', 'ST002', 'ST003'],
    minAgo = 20,
    endIn = 40,
    lead = 'TR001',
    cohort = 'C2026-ICT',
    title = 'T8 live',
    adm = i => 60000,
  } = {},
) {
  const cls = mkClass(ctx, { cohort, title, lead });
  const now = Date.now(),
    start = now - minAgo * 60000;
  const s = ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 1,
    plannedStart: start,
    plannedEnd: now + endIn * 60000,
    actualStart: start,
    actualEnd: null,
    status: 'live',
    substituteLeadId: null,
  });
  const mem = (u, role, a) =>
    ctx.db.t('memberships').insert({
      sessionId: s.id,
      userId: u.id,
      role,
      state: 'active',
      displayName: u.name,
      admittedAt: a,
      joinedAt: a,
    });
  const l = ctx.identity.ensure(lead);
  mem(l, 'lead', start);
  const us = students.map((e, i) => {
    const u = ctx.identity.ensure(e);
    mem(u, 'student', start + adm(i));
    return u;
  });
  return { cls, s, lead: l, us };
}
