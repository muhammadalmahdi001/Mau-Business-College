// Batch-8 assessment helpers (NOT a feature): quiz access, exact-match scoring (same rule as the quiz engine), response matrices.
const key = x => (x || []).map(String).sort().join('|');
export const isRight = (q, ans) => key([].concat(ans ?? [])) === key(q.correct);
export const scoreOf = (qz, answers) =>
  qz.questions.reduce((s, q) => s + (isRight(q, answers?.[q.id]) ? q.points : 0), 0);
export const maxOf = qz => qz.questions.reduce((s, q) => s + q.points, 0);
export const quizFor = (ctx, r, id, staff = true) => {
  const q = ctx.db.t('quizzes').get(String(id || ''));
  if (!q) throw new ctx.HttpError(404, 'quiz_not_found');
  const s = ctx.db.t('sessions').get(q.sessionId);
  if (staff) {
    if (!['trainer', 'admin'].includes(r.user.role)) throw new ctx.HttpError(403, 'staff_only');
    ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'not_your_class');
  }
  return { q, s };
};
export const attemptsOf = (ctx, qz) =>
  ctx.db.t('quiz_attempts').where(a => a.quizId === qz.id && a.submittedAt && a.max > 0);
// rows: attempts, M[i][j] = 1 if attempt i got item j right
export const matrixOf = (ctx, qz) => {
  const at = attemptsOf(ctx, qz);
  return { at, M: at.map(a => qz.questions.map(q => (isRight(q, a.answers?.[q.id]) ? 1 : 0))) };
};
export const quizzesOf = (ctx, o = {}) =>
  ctx.db
    .t('quizzes')
    .where(
      q =>
        q.status !== 'draft' &&
        q.kind !== 'quick' &&
        !q.drill &&
        (!o.cohortId ||
          ctx.db.t('classes').get(ctx.db.t('sessions').get(q.sessionId)?.classId)?.cohortId === o.cohortId),
    );
export const normText = s =>
  String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
export const itemRest = (M, j) => {
  const n = M.length;
  if (n < 3) return null;
  const x = M.map(r => r[j]),
    y = M.map(r => r.reduce((a, b) => a + b, 0) - r[j]);
  const mx = x.reduce((a, b) => a + b, 0) / n,
    my = y.reduce((a, b) => a + b, 0) / n;
  let c = 0,
    dx = 0,
    dy = 0;
  for (let i = 0; i < n; i++) {
    c += (x[i] - mx) * (y[i] - my);
    dx += (x[i] - mx) ** 2;
    dy += (y[i] - my) ** 2;
  }
  return dx && dy ? c / Math.sqrt(dx * dy) : null;
};
export const gradeScale = txt => {
  let sc;
  try {
    sc = txt
      ? JSON.parse(txt)
      : [
          { min: 80, grade: 'Distinction' },
          { min: 65, grade: 'Credit' },
          { min: 50, grade: 'Pass' },
          { min: 0, grade: 'Refer' },
        ];
  } catch {
    return null;
  }
  if (
    !Array.isArray(sc) ||
    sc.length < 2 ||
    !sc.every(x => Number.isFinite(x.min) && typeof x.grade === 'string' && x.grade)
  )
    return null;
  sc = [...sc].sort((a, b) => b.min - a.min);
  if (sc.at(-1).min !== 0 || new Set(sc.map(x => x.min)).size !== sc.length) return null;
  return sc;
};
export const gradeOf = (sc, pct) => sc.find(x => pct >= x.min).grade;
