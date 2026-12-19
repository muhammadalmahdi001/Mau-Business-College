// B6-062: a planned maintenance window: new classes cannot be started inside it, classes scheduled in it are listed, and their trainers and students are notified in advance.
import { svc, act, get, kv, F, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'maintenance-window',
  code: 'B6-062',
  group: 'admin6',
  order: 702,
  who: ['admin'],
  name: 'Maintenance window: blocks class starts, lists affected classes, notifies people',
  closes: { 'LC-505': ['P', 'Planned maintenance blocks starts and notifies; release rollback is B6-051'] },
  st: 'P',
  limit:
    'Blocks starting or opening classes and sends notices; it does not stop the server or move the affected classes (staff must reschedule them).',
  summary:
    'Set a start, an end and a reason. Until the window opens, the list shows every class scheduled inside it. Inside it, “start” and “open” answer 503 with the reason. Trainers and students of affected classes are notified once, 24 hours ahead or immediately if sooner.',
  actions: [
    act('set', 'Schedule window', 'PUT', '/api/v1/b6/admin/maintenance', kv(), {
      fields: [
        F.text('from', 'Starts (YYYY-MM-DD HH:MM, server time)', { optional: false }),
        F.text('to', 'Ends (YYYY-MM-DD HH:MM)', { optional: false }),
        F.text('reason', 'Reason', { optional: false }),
      ],
    }),
    get(
      'Window and affected classes',
      '/api/v1/b6/admin/maintenance',
      tbl('affected', 'title|Class', 'start|Starts|time', 'members|People'),
      { auto: true },
    ),
    act('clear', 'Cancel window', 'DELETE', '/api/v1/b6/admin/maintenance', kv(), {
      confirm: 'Cancel the maintenance window?',
    }),
  ],
  init(ctx) {
    const K = ctx.db.t('kv');
    const key = 'b6:maintenance';
    const cur = () => K.get(key)?.v || null;
    const inside = () => {
      const w = cur();
      return w && Date.now() >= w.from && Date.now() < w.to ? w : null;
    };
    ctx.hooks.around.push(async (r, rt, next) => {
      if (r.method === 'POST' && /\/sessions\/:sid\/(start|open)$/.test(rt.p) && inside())
        throw new ctx.HttpError(503, 'maintenance_window', { reason: inside().reason, until: inside().to });
      return next();
    });
    const affected = w =>
      ctx.db
        .t('sessions')
        .where(
          s =>
            ['scheduled', 'open'].includes(s.status) &&
            s.plannedStart < w.to &&
            (s.plannedEnd || s.plannedStart) > w.from,
        )
        .map(s => ({
          id: s.id,
          title: s.title,
          start: s.plannedStart,
          members: ctx.kit.membersOf(s.id, m => m.state !== 'removed').length,
        }));
    const notify = w => {
      if (w.notified || w.from - Date.now() > 864e5) return;
      for (const s of affected(w))
        ctx.notify(
          ctx.kit.membersOf(s.id, m => m.state !== 'removed').map(m => m.userId),
          {
            type: 'maintenance.notice',
            sessionId: s.id,
            title: 'Planned maintenance affects a class',
            body: `${s.title} is scheduled during maintenance (${w.reason}). Staff will reschedule it.`,
            dedupeKey: `b6maint:${s.id}:${w.from}`,
          },
        );
      K.update(key, { v: { ...w, notified: true } });
    };
    const t = setInterval(() => {
      const w = cur();
      if (w) notify(w);
    }, 600000);
    t.unref();
    ctx.timers.push(t);
    ctx.route('PUT', '/api/v1/b6/admin/maintenance', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { from: 'str:10..20', to: 'str:10..20', reason: 'str:3..200' });
      const f = Date.parse(b.from.replace(' ', 'T')),
        t2 = Date.parse(b.to.replace(' ', 'T'));
      if (!Number.isFinite(f) || !Number.isFinite(t2) || t2 <= f) throw new ctx.HttpError(400, 'bad_window');
      const w = { from: f, to: t2, reason: b.reason, notified: false };
      K.get(key) ? K.update(key, { v: w }) : K.insert({ id: key, v: w });
      ctx.log.audit(r, 'b6.maintenance.set', w);
      notify(w);
      return { window: w, affected: affected(w).length };
    });
    ctx.route('GET', '/api/v1/b6/admin/maintenance', { need: 'admin' }, () => {
      const w = cur();
      return { window: w, active: !!inside(), affected: w ? affected(w) : [] };
    });
    ctx.route('DELETE', '/api/v1/b6/admin/maintenance', { need: 'admin' }, r => {
      if (K.get(key)) K.update(key, { v: null });
      ctx.log.audit(r, 'b6.maintenance.cleared', {});
      return { cleared: true };
    });
  },
});
