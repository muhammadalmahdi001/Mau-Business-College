// B5-058: average clarity, pace and technology ratings of each class's sessions over time with a least-squares trend, per class you lead.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'feedback-trend',
  code: 'B5-058',
  group: 'trainer',
  order: 370,
  who: ['trainer', 'admin'],
  name: 'Feedback trend: are clarity, pace and tech ratings improving?',
  summary:
    'For each class you lead with at least three rated sessions: average rating per session and the slope per session for clarity, pace and tech. A slope below −0.1 reads “declining”, above +0.1 “improving”.',
  actions: [
    get(
      'Trends',
      '/api/v1/b5/trainer/feedback-trend',
      tbl(
        'rows',
        'title|Class',
        'sessions|Rated sessions',
        'clarity|Clarity avg',
        'clarityTrend|Clarity trend',
        'pace|Pace avg',
        'paceTrend|Pace trend',
        'tech|Tech avg',
        'techTrend|Tech trend',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const lab = s => (s === null ? '—' : s < -0.1 ? 'declining' : s > 0.1 ? 'improving' : 'steady');
    const avg = a => Math.round((100 * a.reduce((x, y) => x + y, 0)) / a.length) / 100;
    ctx.route('GET', '/api/v1/b5/trainer/feedback-trend', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const rows = [];
      for (const k of ctx.db.t('classes').where(k => r.user.role === 'admin' || k.leadId === r.user.id)) {
        const per = ctx.db
          .t('sessions')
          .where(s => s.classId === k.id && s.status === 'ended')
          .sort((a, b) => a.plannedStart - b.plannedStart)
          .map(s => ctx.db.t('feedback').where(f => f.sessionId === s.id))
          .filter(l => l.length);
        if (per.length < 3) continue;
        const m = f => per.map(l => avg(l.map(x => +x[f]).filter(Number.isFinite)));
        const slope = a => {
          const lr = ctx.kit.stats.linreg(
            a.map((_, i) => i),
            a,
          );
          return lr ? Math.round(1000 * lr.slope) / 1000 : null;
        };
        const [c, p, t] = [m('clarity'), m('pace'), m('tech')];
        rows.push({
          title: k.title,
          sessions: per.length,
          clarity: avg(c),
          clarityTrend: lab(slope(c)),
          pace: avg(p),
          paceTrend: lab(slope(p)),
          tech: avg(t),
          techTrend: lab(slope(t)),
        });
      }
      return { rows };
    });
  },
});
