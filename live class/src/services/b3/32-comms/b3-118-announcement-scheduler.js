// B3-118: staff schedule a class announcement to be posted automatically at a chosen minute (for example "assignment due in 10 minutes") and the server posts it to chat as an announcement when that time comes.
export default {
  id: 'announcement-scheduler',
  order: 180.1,
  group: 'comms',
  codes: { 'B3-118': ['B', 'Announcement scheduler: timed announcements auto-posted into a live class'] },
  ui: {
    scope: 'session',
    who: ['trainer', 'admin'],
    title: 'Scheduled announcements',
    summary:
      'Queue a message for a number of minutes after the class goes live (or after now, if it is already live). The server posts it as an announcement when due; if the class has ended it is dropped, never posted late.',
    actions: [
      {
        id: 'add',
        label: 'Schedule',
        method: 'POST',
        path: '/api/v1/sessions/:sid/b3/announcements',
        fields: [
          { name: 'text', label: 'Message' },
          { name: 'afterMin', label: 'After (minutes)', type: 'number', default: 10 },
        ],
        render: { type: 'kv' },
      },
      {
        id: 'list',
        label: 'Queued',
        method: 'GET',
        path: '/api/v1/sessions/:sid/b3/announcements',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'items',
          cols: [
            { key: 'text', label: 'Message' },
            { key: 'dueAt', label: 'Due', fmt: 'time' },
            { key: 'status', label: 'Status' },
          ],
        },
      },
      {
        id: 'cancel',
        label: 'Cancel one',
        method: 'DELETE',
        path: '/api/v1/sessions/:sid/b3/announcements/:id',
        fields: [{ name: 'id', label: 'Id' }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_sched_ann');
    ctx.route('POST', '/api/v1/sessions/:sid/b3/announcements', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, { text: 'str:1..500', afterMin: 'num:0..600' });
      if (['ended', 'cancelled', 'archived'].includes(r.session.status))
        throw new ctx.HttpError(409, 'class_over');
      if (T().count(x => x.sessionId === r.session.id && x.status === 'queued') >= 20)
        throw new ctx.HttpError(409, 'queue_full');
      const base = r.session.status === 'live' ? Date.now() : r.session.plannedStart;
      return {
        id: T().insert({
          sessionId: r.session.id,
          text: b.text,
          dueAt: base + Math.round(b.afterMin * 60000),
          status: 'queued',
          by: r.user.id,
          byName: r.user.name,
        }).id,
        dueAt: base + Math.round(b.afterMin * 60000),
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b3/announcements', { need: 'teaching' }, r => ({
      items: T()
        .where(x => x.sessionId === r.session.id)
        .sort((a, c) => a.dueAt - c.dueAt),
    }));
    ctx.route('DELETE', '/api/v1/sessions/:sid/b3/announcements/:id', { need: 'teaching' }, r => {
      const x = T().get(r.params.id);
      if (!x || x.sessionId !== r.session.id || x.status !== 'queued')
        throw new ctx.HttpError(404, 'not_queued');
      T().update(x.id, { status: 'cancelled' });
      return { cancelled: x.id };
    });
    ctx.kit.every(
      'announcement-scheduler',
      15000,
      () => {
        let n = 0;
        for (const x of T().where(a => a.status === 'queued' && a.dueAt <= Date.now())) {
          const s = ctx.db.t('sessions').get(x.sessionId);
          if (!s || ['ended', 'cancelled', 'archived'].includes(s.status)) {
            T().update(x.id, { status: 'dropped' });
            continue;
          }
          if (s.status !== 'live') continue;
          const m = ctx.db.t('chat').insert({
            sessionId: s.id,
            userId: x.by,
            name: x.byName,
            role: 'trainer',
            text: x.text,
            kind: 'announce',
            to: null,
            pinned: false,
            deleted: false,
            ts: Date.now(),
          });
          ctx.rt.publish(s.id, 'chat.message', m);
          T().update(x.id, { status: 'posted', postedAt: Date.now() });
          n++;
        }
        return { posted: n };
      },
      { title: 'Announcement scheduler' },
    );
  },
};
