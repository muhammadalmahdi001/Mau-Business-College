// B9-005: the session numbers (seq) of one class must run 1..n once each; duplicates and holes are reported.
import { rpt, mine } from '../../../lib/b9.js';
export default rpt({
  id: 'series-sequence-audit',
  code: 'B9-005',
  group: 'sched9',
  order: 2005,
  path: '/api/v1/b9/sched/sequence-audit',
  name: 'Series sequence audit: duplicate or missing session numbers in a class',
  summary:
    'Sessions of a class carry a number (1, 2, 3 …) that appears on registers and recording titles. This lists classes where a number appears twice or a number between 1 and the highest is missing, Cancelled sessions keep their number and are counted, because registers and recordings already carry it.',
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'duplicates', label: 'Duplicated numbers' },
    { key: 'missing', label: 'Missing numbers' },
    { key: 'sessions', label: 'Sessions' },
  ],
  run(ctx, r) {
    const by = new Map();
    for (const s of ctx.db.t('sessions').all()) {
      const c = ctx.kit.cls(s);
      if (!c || c.drill || !mine(ctx, r, s)) continue;
      (by.get(c.id) || by.set(c.id, []).get(c.id)).push(s);
    }
    const rows = [];
    for (const [cid, list] of by) {
      const seqs = list.map(s => s.seq).filter(Number.isInteger);
      if (!seqs.length) continue;
      const cnt = new Map();
      for (const x of seqs) cnt.set(x, (cnt.get(x) || 0) + 1);
      const dup = [...cnt]
        .filter(([, n]) => n > 1)
        .map(([k]) => k)
        .sort((a, b) => a - b);
      const max = Math.max(...seqs);
      const miss = [];
      for (let i = 1; i <= max; i++) if (!cnt.has(i)) miss.push(i);
      if (dup.length || miss.length) {
        const c = ctx.db.t('classes').get(cid);
        rows.push({
          title: c.title,
          cohortId: c.cohortId,
          duplicates: dup.join(', ') || '—',
          missing: miss.join(', ') || '—',
          sessions: list.length,
        });
      }
    }
    return { rows, summary: `${rows.length} class(es) with numbering problems.` };
  },
});
