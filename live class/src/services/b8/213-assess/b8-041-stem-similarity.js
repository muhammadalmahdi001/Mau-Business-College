// B8-041: near-duplicate question wordings across quizzes, grouped into clusters.
import { rpt, round } from '../../../lib/b8.js';
import { quizzesOf, normText } from '../../../lib/b8a.js';
const lev = (a, b) => {
  const m = a.length,
    n = b.length;
  let p = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const c = [i];
    for (let j = 1; j <= n; j++)
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[n];
};
export const sim = (a, b) => {
  const A = new Set(a.split(' ')),
    B = new Set(b.split(' '));
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  const jac = i / (A.size + B.size - i || 1);
  const ls = 1 - lev(a, b) / Math.max(a.length, b.length, 1);
  return Math.max(jac, ls);
};
export default rpt({
  id: 'stem-similarity',
  code: 'B8-041',
  group: 'assess8',
  order: 1213,
  path: '/api/v1/b8/assess/stem-similarity',
  name: 'Stem similarity: near-duplicate questions in different quizzes',
  summary:
    'Similarity of two distinct question wordings = the larger of word overlap (Jaccard) and 1 − edit distance ÷ longer length. Pairs at or above the threshold (default 0.8) are joined into clusters so duplicates can be merged or retired.',
  fields: [
    { name: 'threshold', label: 'Similarity threshold', type: 'number', default: 0.8, optional: true },
  ],
  cols: [
    { key: 'cluster', label: 'Cluster' },
    { key: 'text', label: 'Wording' },
    { key: 'quizzes', label: 'Quizzes' },
  ],
  run(ctx, r) {
    const th = Math.max(0.5, Math.min(1, Number(r.query.threshold) || 0.8));
    const items = new Map();
    for (const qz of quizzesOf(ctx)) {
      if (!ctx.kit.mineOrAdmin(r, ctx.db.t('sessions').get(qz.sessionId))) continue;
      for (const it of qz.questions) {
        const k = normText(it.text);
        if (!k) continue;
        const x = items.get(k) || { text: it.text, qs: new Set() };
        x.qs.add(qz.id);
        items.set(k, x);
      }
    }
    const keys = [...items.keys()].slice(0, 1500);
    const par = keys.map((_, i) => i);
    const find = i => (par[i] === i ? i : (par[i] = find(par[i])));
    for (let i = 0; i < keys.length; i++)
      for (let j = i + 1; j < keys.length; j++)
        if (
          Math.abs(keys[i].length - keys[j].length) <=
            Math.max(keys[i].length, keys[j].length) * (1 - th) + 1 &&
          sim(keys[i], keys[j]) >= th
        )
          par[find(i)] = find(j);
    const g = new Map();
    keys.forEach((k, i) => (g.get(find(i)) || g.set(find(i), []).get(find(i))).push(k));
    const rows = [];
    let n = 0;
    for (const l of g.values()) {
      if (l.length < 2) continue;
      n++;
      for (const k of l) rows.push({ cluster: n, text: items.get(k).text, quizzes: items.get(k).qs.size });
    }
    return { rows, clusters: n, summary: `${n} cluster(s) of near-duplicate questions.` };
  },
});
