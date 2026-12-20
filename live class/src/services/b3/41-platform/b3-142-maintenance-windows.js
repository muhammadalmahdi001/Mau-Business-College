// B3-142: admins declare maintenance windows; the scheduler refuses to place classes inside them, and staff with classes in the 48 hours before a window get an automatic heads-up.
import { autoUi } from '../../../core/kit.js';
const DEF = { warnHours: 48 };
export default {
  id: 'maintenance-windows',
  order: 200.8,
  group: 'platform',
  codes: {
    'B3-142': ['B', 'Maintenance windows: scheduler clash check + automatic heads-up to affected staff'],
  },
  ui: {
    ...autoUi('maintenance-windows', {
      title: 'Maintenance windows',
      summary:
        'A window blocks scheduling of classes that overlap it (the scheduler reports it as a conflict) and notifies the leads of already-scheduled classes that fall inside, once, up to the warning horizon before it starts.',
      def: DEF,
      labels: { warnHours: 'Warn staff this many hours ahead' },
      who: ['admin'],
      rows: 'windows',
      cols: [
        { key: 'title', label: 'Window' },
        { key: 'start', label: 'From', fmt: 'time' },
        { key: 'end', label: 'To', fmt: 'time' },
        { key: 'affected', label: 'Classes inside' },
      ],
    }),
    actions: [
      {
        id: 'add',
        label: 'Add window',
        method: 'POST',
        path: '/api/v1/b3/maintenance',
        fields: [
          { name: 'title', label: 'Title' },
          { name: 'start', label: 'Start', type: 'datetime' },
          { name: 'end', label: 'End', type: 'datetime' },
        ],
        render: { type: 'kv' },
      },
      {
        id: 'rm',
        label: 'Remove window',
        method: 'DELETE',
        path: '/api/v1/b3/maintenance/:id',
        fields: [{ name: 'id', label: 'Window id' }],
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const T = () => ctx.db.t('b3_maint');
    const inside = w =>
      ctx.kit.sessionsWhere(
        s => !['cancelled'].includes(s.status) && s.plannedStart < w.end && s.plannedEnd > w.start,
      );
    ctx.conflictChecks.push(({ start, end }) =>
      T()
        .where(w => w.active && start < w.end && end > w.start)
        .map(w => ({ kind: 'maintenance', title: w.title, from: w.start, to: w.end })),
    );
    ctx.route('POST', '/api/v1/b3/maintenance', { need: 'any', roles: ['admin'], status: 201 }, r => {
      const b = ctx.validate(r.body, { title: 'str:3..100', start: 'str:8..40', end: 'str:8..40' });
      const s = Date.parse(b.start),
        e = Date.parse(b.end);
      if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) throw new ctx.HttpError(400, 'bad_window');
      if (e - s > 7 * 86400000) throw new ctx.HttpError(400, 'window_too_long');
      const w = T().insert({ title: b.title, start: s, end: e, active: true, by: r.user.id, warned: false });
      ctx.kit.audit('maintenance.added', { start: s, end: e }, { actorId: r.user.id, actorRole: 'admin' });
      return { id: w.id, affectedClasses: inside(w).length };
    });
    ctx.route('DELETE', '/api/v1/b3/maintenance/:id', { need: 'any', roles: ['admin'] }, r => {
      const w = T().get(r.params.id);
      if (!w) throw new ctx.HttpError(404, 'not_found');
      T().update(w.id, { active: false });
      return { removed: w.id };
    });
    ctx.kit.auto('maintenance-windows', DEF, {
      ranges: { warnHours: '1..336' },
      title: 'Maintenance windows',
      every: [
        600000,
        c => {
          let n = 0;
          for (const w of T().where(
            x => x.active && !x.warned && x.start - Date.now() < c.warnHours * 3600000 && x.end > Date.now(),
          )) {
            const staff = [...new Set(inside(w).flatMap(s => ctx.kit.staffIdsOf(s)))];
            if (staff.length)
              ctx.notify(staff, {
                type: 'maintenance.heads_up',
                title: 'Planned maintenance affects your class',
                body: `${w.title}: ${new Date(w.start).toISOString().slice(0, 16)} to ${new Date(w.end).toISOString().slice(0, 16)} UTC. One or more of your classes fall inside.`,
                dedupeKey: 'maint:' + w.id,
              });
            T().update(w.id, { warned: true });
            n++;
          }
          return { warned: n };
        },
      ],
      extra: () => ({
        windows: T()
          .where(w => w.active && w.end > Date.now())
          .map(w => ({ id: w.id, title: w.title, start: w.start, end: w.end, affected: inside(w).length })),
      }),
    });
  },
};
