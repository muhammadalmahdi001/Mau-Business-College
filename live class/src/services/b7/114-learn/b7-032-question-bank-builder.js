// B7-032: every question ever used in a finished quiz becomes a bank item with its measured difficulty and discrimination, searchable by outcome, band and cohort.
import { svc, get, tbl, F, b7t, round } from '../../../lib/b7.js';
const sig = q =>
  (q.text || '').trim().toLowerCase().replace(/\s+/g, ' ') +
  '|' +
  (q.options || [])
    .map(o => o.text.trim().toLowerCase())
    .sort()
    .join('~');
const key = x => (x || []).map(String).sort().join('|');
export const buildBank = (ctx, { cohortId, outcome, band, minN = 8 } = {}) => {
  const A = ctx.b3.assess;
  const items = new Map();
  for (const qz of ctx.db.t('quizzes').where(q => q.status !== 'draft' && q.kind !== 'quick' && !q.drill)) {
    const s = ctx.db.t('sessions').get(qz.sessionId);
    const c = s && ctx.db.t('classes').get(s.classId);
    if (!c || (cohortId && c.cohortId !== cohortId)) continue;
    const at = A.attempts(qz);
    if (at.length < minN) continue;
    const tags = A.outcomeTags?.(qz.sessionId) || {};
    const totals = at.map(a =>
      qz.questions.reduce((sum, q) => sum + (A.isRight(q, a.answers?.[q.id]) ? 1 : 0), 0),
    );
    qz.questions.forEach(q => {
      const right = at.map(a => (A.isRight(q, a.answers?.[q.id]) ? 1 : 0));
      const p = right.reduce((x, y) => x + y, 0) / at.length;
      const rest = totals.map((t, i) => t - right[i]);
      const mr = rest.reduce((x, y) => x + y, 0) / rest.length,
        mi = p;
      let nu = 0,
        dx = 0,
        dy = 0;
      right.forEach((v, i) => {
        nu += (v - mi) * (rest[i] - mr);
        dx += (v - mi) ** 2;
        dy += (rest[i] - mr) ** 2;
      });
      const disc = dx && dy ? nu / Math.sqrt(dx * dy) : null;
      const k = sig(q);
      const e = items.get(k) || {
        id: 'bk_' + Buffer.from(k).toString('base64url').slice(0, 14) + k.length,
        text: q.text,
        type: q.type,
        options: q.options,
        correct: q.correct,
        points: q.points,
        uses: 0,
        nSum: 0,
        pSum: 0,
        dSum: 0,
        dN: 0,
        outcome: null,
        cohorts: new Set(),
      };
      e.uses++;
      e.nSum += at.length;
      e.pSum += p * at.length;
      if (disc !== null) {
        e.dSum += disc;
        e.dN++;
      }
      e.outcome = e.outcome || tags[qz.id + ':' + q.id] || null;
      e.cohorts.add(c.cohortId);
      items.set(k, e);
    });
  }
  const rows = [...items.values()].map(e => {
    const p = e.pSum / e.nSum;
    return {
      id: e.id,
      text: e.text,
      type: e.type,
      outcome: e.outcome,
      p: round(p, 2),
      disc: e.dN ? round(e.dSum / e.dN, 2) : null,
      n: e.nSum,
      uses: e.uses,
      band: p > 0.85 ? 'easy' : p < 0.35 ? 'hard' : 'medium',
      cohorts: [...e.cohorts],
      options: e.options,
      correct: e.correct,
      points: e.points,
    };
  });
  return rows
    .filter(r => (!outcome || r.outcome === outcome.toLowerCase()) && (!band || r.band === band))
    .sort((a, b) => (b.disc ?? -1) - (a.disc ?? -1));
};
export default svc({
  id: 'question-bank-builder',
  code: 'B7-032',
  group: 'learn7',
  order: 840,
  who: ['trainer', 'admin'],
  name: 'Question bank: finished-quiz questions pooled with measured difficulty and discrimination',
  summary:
    'Questions with identical text and options are merged across quizzes. For each: how many learners answered, share correct (p), average corrected item–rest correlation, the outcome tag if any, and a band (easy above 0.85, hard below 0.35). Items from quizzes with fewer than 8 attempts are left out. Used by the blueprint assembler.',
  actions: [
    get(
      'Bank',
      '/api/v1/b7/learn/bank',
      tbl(
        'items',
        'text|Question',
        'outcome|Outcome',
        'p|Share correct',
        'disc|Discrimination',
        'n|Answers',
        'band|Band',
        'uses|Quizzes',
      ),
      {
        auto: true,
        fields: [
          F.cohort({ optional: true }),
          F.text('outcome', 'Outcome'),
          F.sel('band', 'Band', ['easy', 'medium', 'hard'], ''),
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.b7 = ctx.b7 || {};
    ctx.b7.bank = o => buildBank(ctx, o);
    ctx.route('GET', '/api/v1/b7/learn/bank', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const items = buildBank(ctx, {
        cohortId: r.query.cohortId,
        outcome: r.query.outcome,
        band: r.query.band,
      });
      return {
        count: items.length,
        items: items.slice(0, 300).map(({ options, correct, points, ...x }) => x),
      };
    });
  },
});
