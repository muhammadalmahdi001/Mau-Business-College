// B3-017: when a live class passes its planned end, asks the lead whether to extend; extension is capped by the class's maximum duration and is ledgered.
import { autoUi } from '../../../core/kit.js';
const DEF = { promptAfterMin: 0, maxExtraMin: 30 };
export default {
  id: 'overrun-extension',
  order: 115,
  group: 'autopilot',
  codes: {
    'B3-017': [
      'B',
      'Overrun extension: prompt the lead at planned end, extend within max duration, ledgered; otherwise normal auto-close',
    ],
  },
  ui: {
    ...autoUi('overrun-extension', {
      title: 'Overrun extension',
      summary:
        'At planned end the lead is prompted to extend. If nobody answers, the existing auto-close ends the class after its grace period. Extensions never exceed the class maximum duration.',
      def: DEF,
      labels: {
        promptAfterMin: 'Prompt N min after planned end',
        maxExtraMin: 'Largest single extension (min)',
      },
      rows: 'prompts',
      cols: [
        { key: 'title', label: 'Class' },
        { key: 'promptedAt', label: 'Prompted', fmt: 'time' },
        { key: 'extendedBy', label: 'Extended by (min)' },
      ],
    }),
    scope: 'session',
    who: ['staff'],
    live: 'live/b3-017-overrun.js',
    actions: [
      ...autoUi('overrun-extension', { def: DEF, rows: 'prompts', cols: [{ key: 'title', label: 'Class' }] })
        .actions,
      {
        id: 'extend',
        label: 'Extend class',
        method: 'POST',
        path: '/api/v1/sessions/:sid/overrun/extend',
        fields: [{ name: 'minutes', label: 'Extra minutes', type: 'number', default: 15 }],
        render: { type: 'kv', keys: ['plannedEnd', 'extendedBy', 'capMin'], fmt: { plannedEnd: 'time' } },
      },
    ],
  },
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'b3-overrun', { promptedAt: null, extendedBy: 0 });
    const cap = (s, cls) => (s.actualStart || s.plannedStart) + cls.policy.maxDurationMin * 60000;
    ctx.route('POST', '/api/v1/sessions/:sid/overrun/extend', { need: 'lead' }, r => {
      const b = ctx.validate(r.body, { minutes: 'int:1..120' });
      if (!['live', 'paused'].includes(r.session.status)) throw new ctx.HttpError(409, 'not_live');
      const maxExtra = ctx.kit.cfg('overrun-extension', DEF).get().maxExtraMin;
      if (b.minutes > maxExtra) throw new ctx.HttpError(400, 'extension_too_long', { maxExtra });
      const newEnd = r.session.plannedEnd + b.minutes * 60000;
      if (newEnd > cap(r.session, r.cls))
        throw new ctx.HttpError(409, 'exceeds_max_duration', { capMin: r.cls.policy.maxDurationMin });
      ctx.db.t('sessions').update(r.session.id, { plannedEnd: newEnd });
      const s = st(r.session.id);
      s.extendedBy += b.minutes;
      ctx.save();
      ctx.log.audit(r, 'session.extended', { minutes: b.minutes, newEnd });
      ctx.rt.publish(r.session.id, 'class.extended', { endsAt: newEnd, minutes: b.minutes });
      return { plannedEnd: newEnd, extendedBy: s.extendedBy, capMin: r.cls.policy.maxDurationMin };
    });
    ctx.kit.auto('overrun-extension', DEF, {
      ranges: { promptAfterMin: '0..30', maxExtraMin: '5..120' },
      title: 'Overrun prompt',
      every: [
        10000,
        c => {
          let n = 0;
          for (const s of ctx.kit.sessionsWhere(x => x.status === 'live')) {
            if (Date.now() < s.plannedEnd + c.promptAfterMin * 60000) continue;
            const state = st(s.id);
            if (state.promptedAt && state.promptedAt >= s.plannedEnd - 1) continue;
            state.promptedAt = Date.now();
            ctx.save();
            ctx.rt.publish(
              s.id,
              'overrun.prompt',
              {
                options: [10, 15, 30].filter(m => m <= c.maxExtraMin),
                closesAt: s.plannedEnd + ctx.kit.cls(s).policy.autoCloseMin * 60000,
              },
              { staffOnly: true },
            );
            n++;
          }
          return { prompted: n };
        },
      ],
      extra: r => ({
        prompts: ctx.kit
          .sessionsWhere(
            x => ctx.db.t('sstate').get(x.id + ':b3-overrun')?.v.promptedAt && ctx.kit.mineOrAdmin(r, x),
          )
          .map(x => ({
            title: ctx.kit.cls(x).title,
            promptedAt: st(x.id).promptedAt,
            extendedBy: st(x.id).extendedBy,
          })),
      }),
    });
  },
};
