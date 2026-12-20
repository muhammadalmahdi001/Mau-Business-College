// B6-079: a draft poll can be given an opening time inside the class; at that time the server opens it, announces it to the room and starts its countdown.
import { svc, act, get, kv, F, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'scheduled-poll-opener',
  code: 'B6-079',
  group: 'sched6',
  order: 732,
  scope: 'session',
  who: ['staff'],
  name: 'Scheduled poll opening: a draft poll opens itself at a set minute of the class',
  closes: { 'LC-188': ['B', 'Polls can be scheduled to open automatically at a chosen time'] },
  summary:
    'Set “open in N minutes from now” on a draft poll. A 5-second timer opens it (only if the class is live and the poll is still a draft), publishes the normal poll-opened message to the room and audits it. Cancel any time before.',
  actions: [
    act('set', 'Schedule poll', 'POST', '/api/v1/sessions/:sid/polls/:pid/b6/schedule', kv(), {
      fields: [F.text('pid', 'Poll id', { optional: false }), F.num('inMinutes', 'Open in (minutes)', 5)],
    }),
    get(
      'Scheduled',
      '/api/v1/sessions/:sid/b6/poll-schedule',
      tbl('rows', 'title|Poll', 'openAt|Opens|time', 'status|State'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const S = () => ctx.db.t('b6_poll_schedule');
    const P = () => ctx.db.t('polls');
    const open = sch => {
      const p = P().get(sch.pollId);
      const s = ctx.db.t('sessions').get(sch.sessionId);
      if (!p || p.status !== 'draft' || s?.status !== 'live') {
        S().update(sch.id, { state: 'skipped' });
        return;
      }
      P().update(p.id, {
        status: 'open',
        openedAt: Date.now(),
        closesAt: p.durationSec ? Date.now() + p.durationSec * 1000 : null,
      });
      S().update(sch.id, { state: 'opened', openedAt: Date.now() });
      ctx.rt.publish(sch.sessionId, 'poll.opened', {
        id: p.id,
        title: p.title,
        type: p.type,
        anonymous: p.anonymous,
        timed: p.durationSec,
        options: p.options?.map(o => ({ id: o.id, text: o.text })),
      });
      ctx.audit.append({
        type: 'poll.opened',
        sessionId: sch.sessionId,
        actorId: 'system',
        actorRole: 'system',
        targetId: p.id,
        payload: { scheduled: true },
      });
    };
    const t = setInterval(() => {
      for (const x of S().where(y => y.state === 'waiting' && y.openAt <= Date.now())) {
        try {
          open(x);
        } catch (e) {
          ctx.log.error('scheduled_poll_failed', { msg: e.message });
        }
      }
    }, 5000);
    t.unref();
    ctx.timers.push(t);
    ctx.route('POST', '/api/v1/sessions/:sid/polls/:pid/b6/schedule', { need: 'teaching' }, r => {
      const p = ctx.polls.get(r, r.params.pid);
      if (p.status !== 'draft') throw new ctx.HttpError(409, 'poll_not_draft');
      const b = ctx.validate(r.body, { inMinutes: 'int:1..240' });
      for (const x of S().where(y => y.pollId === p.id && y.state === 'waiting'))
        S().update(x.id, { state: 'cancelled' });
      const x = S().insert({
        sessionId: r.session.id,
        pollId: p.id,
        openAt: Date.now() + b.inMinutes * 60000,
        state: 'waiting',
      });
      ctx.log.audit(r, 'b6.poll.scheduled', { inMinutes: b.inMinutes }, p.id);
      return { id: x.id, openAt: x.openAt };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b6/poll-schedule', { need: 'staff' }, r => ({
      rows: S()
        .where(x => x.sessionId === r.session.id)
        .map(x => ({ title: P().get(x.pollId)?.title, openAt: x.openAt, status: x.state })),
    }));
  },
});
