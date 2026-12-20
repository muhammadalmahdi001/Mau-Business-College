// B11-033: the trainer prepares polls before class: a validated queue in the order they will be launched, launched with one action (LC-460).
import { multi, sget, b11t } from '../../../lib/b11.js';
export const validatePoll = d => {
  const errs = [];
  const q = String(d.question || '').trim();
  if (q.length < 5 || q.length > 300) errs.push('question must be 5 to 300 characters');
  const opts = (d.options || []).map(x => String(x).trim()).filter(Boolean);
  if (opts.length < 2 || opts.length > 8) errs.push('two to eight options');
  if (new Set(opts.map(x => x.toLowerCase())).size !== opts.length) errs.push('options must differ');
  if (opts.some(x => x.length > 120)) errs.push('an option is longer than 120 characters');
  const secs = d.durationSec ?? 60;
  if (!(secs >= 10 && secs <= 3600)) errs.push('duration 10 to 3600 seconds');
  return { ok: !errs.length, errors: errs, clean: { question: q, options: opts, durationSec: secs } };
};
export default multi({
  id: 'poll-staging',
  code: 'B11-033',
  group: 'content11',
  order: 4133,
  who: ['trainer', 'admin'],
  st: 'K',
  live: 'live/b11-prep.js',
  limit:
    'TEST IN BROWSER: in the trainer panel add three polls, reorder them, launch the first; students must see it open.',
  closes: {
    'LC-460': [
      'K',
      'Validated, ordered poll queue per session and one-step launch through the poll service are built and tested; the preparation screen needs a browser',
    ],
  },
  name: 'Poll preparation queue: validate, order and launch',
  summary:
    'The trainer writes polls ahead of class. Each is checked (question length, two to eight different options, sensible time limit), kept in order, and launched with one action that creates and opens the real poll. Used polls are marked so they are not launched twice.',
  actions: [
    sget(
      'Prepared polls',
      '/api/v1/sessions/:sid/b11/poll-queue',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'position', label: '#' },
          { key: 'question', label: 'Question' },
          { key: 'options', label: 'Options' },
          { key: 'state', label: 'State' },
        ],
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    const q = sid =>
      T('poll_queue')
        .where(x => x.sid === sid)
        .sort((a, b) => a.position - b.position);
    ctx.route('GET', '/api/v1/sessions/:sid/b11/poll-queue', { need: 'staff' }, r => ({
      result: {
        rows: q(r.session.id).map(x => ({
          id: x.id,
          position: x.position,
          question: x.question,
          options: x.options.length,
          state: x.launchedPollId ? 'launched' : 'ready',
          durationSec: x.durationSec,
        })),
      },
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/poll-queue', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, {
        question: 'str:1..400',
        options: 'arr:0..20',
        durationSec: 'num:0..100000?',
      });
      const v = validatePoll(b);
      if (!v.ok) throw new ctx.HttpError(422, 'poll_invalid', { errors: v.errors });
      const n = q(r.session.id).length;
      return {
        result: T('poll_queue').insert({
          sid: r.session.id,
          position: n + 1,
          ...v.clean,
          createdBy: r.user.id,
        }),
      };
    });
    ctx.route('PUT', '/api/v1/sessions/:sid/b11/poll-queue/order', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { ids: 'arr:1..100' });
      const cur = q(r.session.id);
      if (b.ids.length !== cur.length || !cur.every(x => b.ids.includes(x.id)))
        throw new ctx.HttpError(400, 'ids_must_match_queue');
      b.ids.forEach((id, i) => T('poll_queue').update(id, { position: i + 1 }));
      return { result: { ok: true } };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/b11/poll-queue/:pid/launch', { need: 'staff' }, async r => {
      const it = T('poll_queue').get(r.params.pid);
      if (!it || it.sid !== r.session.id) throw new ctx.HttpError(404, 'not_found');
      if (it.launchedPollId) throw new ctx.HttpError(409, 'already_launched');
      if (r.session.status !== 'live') throw new ctx.HttpError(409, 'class_not_live');
      const hdr = {
        'content-type': 'application/json',
        authorization: r.headers.authorization,
        'x-nonce': 'b11' + Math.random().toString(36).slice(2),
        'x-ts': String(Date.now()),
      };
      const mk = await fetch(`http://127.0.0.1:${ctx.port}/api/v1/sessions/${r.session.id}/polls`, {
        method: 'POST',
        headers: hdr,
        body: JSON.stringify({
          title: it.question,
          question: it.question,
          type: 'single',
          options: it.options,
          durationSec: Math.round(it.durationSec),
        }),
      });
      const pj = await mk.json().catch(() => ({}));
      if (!mk.ok) throw new ctx.HttpError(mk.status, pj.error || 'poll_create_failed', pj);
      const pid = pj.poll?.id || pj.id;
      const op = await fetch(
        `http://127.0.0.1:${ctx.port}/api/v1/sessions/${r.session.id}/polls/${pid}/open`,
        {
          method: 'POST',
          headers: { ...hdr, 'x-nonce': 'b11o' + Math.random().toString(36).slice(2) },
          body: '{}',
        },
      );
      if (!op.ok) throw new ctx.HttpError(op.status, 'poll_open_failed');
      T('poll_queue').update(it.id, { launchedPollId: pid });
      return { result: { pollId: pid } };
    });
  },
});
