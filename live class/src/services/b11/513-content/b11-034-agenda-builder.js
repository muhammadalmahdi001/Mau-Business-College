// B11-034: the trainer prepares the agenda: time budget against the class length, overrun warning, start offsets (LC-461).
import { multi, sget } from '../../../lib/b11.js';
export function planAgenda(items, classMinutes) {
  let at = 0;
  const rows = (items || []).map((x, i) => {
    const m = Math.max(1, Math.min(240, Math.round(+x.minutes || 5)));
    const row = {
      id: x.id || 'a' + (i + 1),
      title: String(x.title || '')
        .trim()
        .slice(0, 100),
      minutes: m,
      startsAtMin: at,
      endsAtMin: at + m,
    };
    at += m;
    return row;
  });
  const total = at,
    spare = classMinutes - total;
  const warnings = [];
  if (rows.some(r => !r.title)) warnings.push('an item has no title');
  if (spare < 0) warnings.push(`the agenda is ${-spare} minutes longer than the class`);
  else if (spare > Math.max(10, classMinutes * 0.25)) warnings.push(`${spare} minutes are unplanned`);
  if (classMinutes >= 90 && !rows.some(r => /break/i.test(r.title)))
    warnings.push('no break planned in a class of 90 minutes or more');
  return { items: rows, totalMinutes: total, classMinutes, spareMinutes: spare, warnings, fits: spare >= 0 };
}
export default multi({
  id: 'agenda-builder',
  code: 'B11-034',
  group: 'content11',
  order: 4134,
  who: ['trainer', 'admin'],
  st: 'K',
  live: 'live/b11-prep.js',
  limit:
    'TEST IN BROWSER: in the trainer’s preparation screen add, reorder and save agenda items; the totals and warnings must update as you type and the saved agenda must show in the class.',
  closes: {
    'LC-461': [
      'K',
      'Time-budget planning with start offsets and warnings, saved into the live agenda, is built and tested; the editing screen needs a browser',
    ],
  },
  name: 'Agenda preparation with time budget and warnings',
  summary:
    'Plans the agenda against the real class length: when each item starts, total minutes, spare or overrun, a missing break in a long class. Saving writes the agenda the class already uses.',
  actions: [
    sget(
      'Plan my agenda',
      '/api/v1/sessions/:sid/b11/agenda-plan',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const mins = s => Math.round((s.plannedEnd - s.plannedStart) / 60000);
    ctx.route('GET', '/api/v1/sessions/:sid/b11/agenda-plan', { need: 'staff' }, r => ({
      result: planAgenda(
        ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null }).items,
        mins(r.session),
      ),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/agenda-plan', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { items: 'arr:0..30', save: 'bool?' });
      const plan = planAgenda(b.items, mins(r.session));
      if (b.save) {
        const a = ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null });
        a.items = plan.items.map(x => ({ id: x.id, title: x.title, minutes: x.minutes, done: false }));
        ctx.save();
        ctx.rt.publish(r.session.id, 'agenda.state', a);
        ctx.log.audit(r, 'agenda.saved', { items: a.items.length });
      }
      return { result: plan };
    });
  },
});
