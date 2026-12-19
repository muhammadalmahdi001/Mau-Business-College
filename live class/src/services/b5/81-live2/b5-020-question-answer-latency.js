// B5-020: time from a student question to the trainer's answer, recorded by watching the answer route (answers carry no timestamp of their own).
import { svc, get, tbl, kv } from '../../../lib/b5.js';
import { quant } from '../../../lib/b5.js';
export default svc({
  id: 'question-answer-latency',
  code: 'B5-020',
  group: 'live2',
  scope: 'session',
  order: 325,
  who: ['staff'],
  name: 'Question answer latency: median and 90th percentile time to answer',
  summary:
    'When staff answer a question the latency (answer time − asked time) is stored. Shows median, p90, slowest and the list, so a lead can see whether students wait too long for answers.',
  actions: [
    get(
      'Latency',
      '/api/v1/sessions/:sid/b5/answer-latency',
      tbl('rows', 'text|Question', 'by|Answered by', 'latencySec|Seconds'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = () => ctx.db.t('b5_q_latency');
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method === 'POST' && route.p === '/api/v1/sessions/:sid/questions/:qid/answer' && r.session) {
        const q = ctx.db.t('questions').get(r.params.qid);
        if (q && !T().find(x => x.qid === q.id))
          T().insert({
            qid: q.id,
            sessionId: r.session.id,
            askedBy: q.userId,
            answeredBy: r.user.id,
            askedAt: q.createdAt,
            answeredAt: Date.now(),
            latencyMs: Date.now() - q.createdAt,
            text: String(q.text).slice(0, 100),
          });
      }
      return out;
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b5/answer-latency', { need: 'staff' }, r => {
      const rows = T()
        .where(x => x.sessionId === r.session.id)
        .sort((a, b) => a.answeredAt - b.answeredAt);
      const l = rows.map(x => x.latencyMs / 1000);
      const open = ctx.db.t('questions').count(q => q.sessionId === r.session.id && q.status === 'open');
      return {
        answered: rows.length,
        stillOpen: open,
        medianSec: l.length ? Math.round(quant(l, 0.5)) : null,
        p90Sec: l.length ? Math.round(quant(l, 0.9)) : null,
        slowestSec: l.length ? Math.round(Math.max(...l)) : null,
        rows: rows.map(x => ({
          text: x.text,
          by: ctx.kit.userName(x.answeredBy),
          latencySec: Math.round(x.latencyMs / 1000),
        })),
      };
    });
  },
});
