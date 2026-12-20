// B3-098: forecasts which recordings and chat will be disposed of in the coming days under each class's retention policy, excluding anything under legal hold.
export default {
  id: 'retention-forecast',
  order: 160.7,
  group: 'integrity',
  codes: {
    'B3-098': ['B', 'Retention forecast: upcoming recording/chat disposals by day, legal holds excluded'],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Retention forecast',
    summary:
      "Mirrors the retention job's rule (class policy.retentionDays after the class ended) and shows what the next run(s) would dispose of within the window, plus what is blocked by a hold. Read-only: it never deletes.",
    actions: [
      {
        id: 'run',
        label: 'Forecast',
        method: 'GET',
        path: '/api/v1/b3/integrity/retention-forecast',
        fields: [{ name: 'days', label: 'Window (days)', type: 'number', default: 14, optional: true }],
        auto: true,
        render: {
          type: 'table',
          rows: 'due',
          cols: [
            { key: 'day', label: 'Disposal day' },
            { key: 'recordings', label: 'Recordings' },
            { key: 'mb', label: 'MB' },
            { key: 'chat', label: 'Chat messages' },
            { key: 'held', label: 'Blocked by hold' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const DAY = 86400000;
    ctx.route('GET', '/api/v1/b3/integrity/retention-forecast', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { days: 'int:1..365?' });
      const horizon = Date.now() + (b.days ?? 14) * DAY;
      const held = sid => !!ctx.db.t('legal_holds').find(h => h.sessionId === sid && !h.releasedAt);
      const by = new Map();
      const slot = d => {
        const k = ctx.kit.tz.dayKey(d);
        return by.get(k) || by.set(k, { day: k, recordings: 0, bytes: 0, chat: 0, held: 0 }).get(k);
      };
      for (const x of ctx.db
        .t('recordings')
        .where(x => ['complete', 'incomplete', 'failed', 'interrupted'].includes(x.state))) {
        const s = ctx.db.t('sessions').get(x.sessionId),
          c = s && ctx.db.t('classes').get(s.classId);
        if (!c) continue;
        const due = (s.actualEnd || s.plannedEnd) + c.policy.retentionDays * DAY;
        if (due > horizon) continue;
        const e = slot(Math.max(due, Date.now()));
        if (held(s.id)) e.held++;
        else {
          e.recordings++;
          e.bytes += x.size ?? x.bytes ?? 0;
        }
      }
      for (const m of ctx.db.t('chat').where(m => !m.purged && m.text)) {
        const s = ctx.db.t('sessions').get(m.sessionId);
        if (!s || s.status !== 'ended') continue;
        const c = ctx.db.t('classes').get(s.classId);
        const due = s.actualEnd + c.policy.retentionDays * DAY;
        if (due > horizon) continue;
        const e = slot(Math.max(due, Date.now()));
        if (held(s.id)) e.held++;
        else e.chat++;
      }
      return {
        due: [...by.values()]
          .sort((a, c) => (a.day < c.day ? -1 : 1))
          .map(({ bytes, ...e }) => ({ ...e, mb: ctx.kit.stats.round(bytes / 1048576, 1) })),
        note: 'Sizes appear only where the recording row recorded a byte count.',
      };
    });
  },
};
