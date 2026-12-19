// B3-141: admin-controlled drain for deployments: while on, no new class can be created or started and nobody can join a class that is not already live, but classes already running continue untouched.
export default {
  id: 'drain-mode',
  order: 200.7,
  group: 'platform',
  codes: {
    'B3-141': ['B', 'Drain mode: block new classes/starts/joins-to-idle-classes while live classes finish'],
  },
  ui: {
    scope: 'global',
    who: ['admin', 'trainer'],
    title: 'Drain mode',
    summary:
      'Use before a restart or upgrade: turn it on, wait until "live classes" reaches 0, then deploy. Running classes are not interrupted. Turning it off restores normal operation. Every change is recorded.',
    actions: [
      {
        id: 'status',
        label: 'Status',
        method: 'GET',
        path: '/api/v1/b3/drain',
        fields: [],
        auto: true,
        who: ['admin', 'trainer'],
        render: { type: 'kv' },
      },
      {
        id: 'on',
        label: 'Start draining',
        method: 'POST',
        path: '/api/v1/b3/drain/on',
        fields: [{ name: 'reason', label: 'Reason' }],
        who: ['admin'],
        confirm: 'Block new classes and starts now?',
        render: { type: 'kv' },
      },
      {
        id: 'off',
        label: 'Stop draining',
        method: 'POST',
        path: '/api/v1/b3/drain/off',
        fields: [],
        who: ['admin'],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const get = () => KV().get('b3drain')?.v || { on: false };
    const set = v =>
      KV().get('b3drain') ? KV().update('b3drain', { v }) : KV().insert({ id: 'b3drain', v });
    ctx.b3.drain = { on: () => get().on };
    ctx.hooks.around.push(async (r, route, next) => {
      const d = get();
      if (d.on && r.method === 'POST' && r.user?.role !== 'admin') {
        if (route.p === '/api/v1/classes' || route.p === '/api/v1/classes/instant')
          throw new ctx.HttpError(503, 'draining', { reason: d.reason });
        if (
          r.session &&
          (route.p === '/api/v1/sessions/:sid/start' ||
            (route.p === '/api/v1/sessions/:sid/join' && !['live', 'paused'].includes(r.session.status)))
        )
          throw new ctx.HttpError(503, 'draining', { reason: d.reason });
      }
      return next();
    });
    const status = () => {
      const d = get();
      return {
        draining: d.on,
        since: d.since || null,
        reason: d.reason || null,
        liveClasses: ctx.db.t('sessions').count(s => ['live', 'paused'].includes(s.status)),
        safeToDeploy: d.on && ctx.db.t('sessions').count(s => ['live', 'paused'].includes(s.status)) === 0,
      };
    };
    ctx.route('GET', '/api/v1/b3/drain', { need: 'any', roles: ['admin', 'trainer'] }, status);
    ctx.route('POST', '/api/v1/b3/drain/on', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.body, { reason: 'str:3..200' });
      set({ on: true, since: Date.now(), reason: b.reason });
      ctx.kit.audit('drain.on', { reason: b.reason }, { actorId: r.user.id, actorRole: 'admin' });
      return status();
    });
    ctx.route('POST', '/api/v1/b3/drain/off', { need: 'any', roles: ['admin'] }, r => {
      set({ on: false });
      ctx.kit.audit('drain.off', {}, { actorId: r.user.id, actorRole: 'admin' });
      return status();
    });
  },
};
