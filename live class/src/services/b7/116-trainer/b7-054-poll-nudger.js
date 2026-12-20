// B7-054: an open poll with a low response rate sends one gentle prompt to the students who have not answered.
import { autoSvc, b7t } from '../../../lib/b7.js';
export default autoSvc({
  id: 'poll-nudger',
  code: 'B7-054',
  group: 'trainer7',
  order: 875,
  name: 'Poll nudger: students who have not answered an open poll are prompted once',
  who: ['trainer', 'admin'],
  summary:
    'Every 15 seconds, for each open poll in a live class that has been open at least the delay and whose response rate is below the limit, each active student with no response gets one notification and one on-screen prompt. A poll is nudged only once. Anonymous polls are handled by the anonymous key, so nobody is identified.',
  def: { afterSec: 45, maxRatePct: 80 },
  labels: { afterSec: 'Nudge after (seconds)', maxRatePct: 'Only below this response rate %' },
  ranges: { afterSec: '10..600', maxRatePct: '1..100' },
  everyMs: 15000,
  rows: 'log',
  cols: [
    { key: 'at', label: 'When', fmt: 'time' },
    { key: 'title', label: 'Poll' },
    { key: 'nudged', label: 'Students nudged' },
    { key: 'ratePct', label: 'Rate at nudge %' },
  ],
  run(ctx, cfg) {
    const L = b7t(ctx)('poll_nudges');
    let n = 0;
    for (const p of ctx.db
      .t('polls')
      .where(p => p.status === 'open' && p.openedAt && Date.now() - p.openedAt >= cfg.afterSec * 1000)) {
      if (L.find(x => x.pollId === p.id)) continue;
      const s = ctx.db.t('sessions').get(p.sessionId);
      if (s?.status !== 'live') continue;
      const active = ctx.kit
        .membersOf(s.id, m => m.role === 'student' && m.state === 'active')
        .map(m => m.userId);
      if (!active.length) continue;
      const answered = new Set(
        ctx.db
          .t('poll_responses')
          .where(x => x.pollId === p.id)
          .map(x => x.userId || x.anonKey),
      );
      const todo = active.filter(u => !answered.has(u));
      const rate = (100 * (active.length - todo.length)) / active.length;
      if (rate >= cfg.maxRatePct || !todo.length) continue;
      ctx.notify(todo, {
        type: 'poll.nudge',
        sessionId: s.id,
        title: 'A poll is waiting for you',
        body: `“${String(p.title).slice(0, 60)}” is open. Please answer.`,
        dedupeKey: 'b7pn:' + p.id,
      });
      ctx.rt.publish(s.id, 'poll.nudge', { pollId: p.id, title: p.title }, { to: todo });
      L.insert({
        at: Date.now(),
        pollId: p.id,
        title: p.title,
        nudged: todo.length,
        ratePct: Math.round(rate),
      });
      n += todo.length;
    }
    return { nudged: n };
  },
  extra: ctx => ({
    log: b7t(ctx)('poll_nudges')
      .all()
      .sort((a, b) => b.at - a.at)
      .slice(0, 50),
  }),
});
