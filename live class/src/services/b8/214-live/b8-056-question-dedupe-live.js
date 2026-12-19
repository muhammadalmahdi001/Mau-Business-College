// B8-056: near-duplicate student questions in a live class are linked to the first one and counted, nothing is deleted.
import { watched } from '../../../lib/b8.js';
const tok = s =>
  new Set(
    String(s)
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .split(/\s+/)
      .filter(w => w.length > 2),
  );
export const jac = (a, b) => {
  const A = tok(a),
    B = tok(b);
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return i / (A.size + B.size - i || 1);
};
export default watched({
  id: 'question-dedupe-live',
  code: 'B8-056',
  group: 'live8',
  order: 1314,
  path: '/api/v1/b8/live/question-dupes',
  name: 'Live question de-duplication: repeat questions linked to the first and counted',
  summary:
    'Open questions of live classes are compared by word overlap (Jaccard ≥ 0.6 by default). A later question similar to an earlier one gets a link to it; the first one shows how many students asked the same thing. Questions are never removed or hidden.',
  fields: [{ name: 'threshold', label: 'Similarity', type: 'number', default: 0.6, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'question', label: 'First question' },
    { key: 'askedBy', label: 'Students asking' },
  ],
  run(ctx, r) {
    const th = Math.max(0.3, Math.min(1, Number(r.query.threshold) || 0.6));
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const qs = ctx.db
        .t('questions')
        .where(q => q.sessionId === s.id && q.status === 'open')
        .sort((a, b) => a.createdAt - b.createdAt);
      const firsts = [];
      for (const q of qs) {
        const f = firsts.find(x => jac(x.q.text, q.text) >= th);
        if (f) {
          if (r.system && q.dupOf !== f.q.id) ctx.db.t('questions').update(q.id, { dupOf: f.q.id });
          f.group.push(q);
        } else firsts.push({ q, group: [q] });
      }
      for (const f of firsts) {
        const n = new Set(f.group.map(x => x.userId)).size;
        if (f.group.length > 1) rows.push({ title: ctx.kit.cls(s).title, question: f.q.text, askedBy: n });
        if (r.system && f.q.askedCount !== n) ctx.db.t('questions').update(f.q.id, { askedCount: n });
      }
    }
    return { rows, summary: `${rows.length} repeated question(s).` };
  },
});
