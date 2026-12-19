// B12-016 (LC-474): the student’s view of the class agenda: items in order, which one is running now, what is done, an estimate of the time left in each item and the running timer. Students only read; the trainer’s agenda tools are unchanged.
import { multi, sget } from '../../../lib/b12.js';
export default multi({
  id: 'student-agenda',
  code: 'B12-016',
  group: 'comms12',
  order: 6016,
  scope: 'session',
  who: ['member'],
  st: 'B',
  closes: {
    'LC-474': [
      'B',
      'Students see the class agenda with the current item, completed items, planned minutes and the running timer; read-only',
    ],
  },
  name: 'Class agenda for students',
  summary:
    'Shows the plan for the class: each agenda item with its planned minutes, which one is happening now, which are finished and which are still to come, how far into the class we are, and any running timer. It updates through the same live channel the trainer’s tools use.',
  actions: [
    sget('Class agenda', '/api/v1/sessions/:sid/b12/agenda', { type: 'kv' }, { who: ['member'], auto: true }),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b12/agenda', { need: 'access' }, r => {
      const ag = ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null });
      const tm = ctx.sstate(r.session.id, 'timer', { label: '', endsAt: null });
      const now = Date.now();
      const cur = ag.items.findIndex(x => x.id === ag.currentId);
      const items = ag.items.map((x, i) => ({
        id: x.id,
        title: x.title,
        minutes: x.minutes ?? null,
        state:
          x.done || x.doneAt ? 'done' : x.id === ag.currentId ? 'now' : cur >= 0 && i < cur ? 'done' : 'next',
        startedAt: x.startedAt || null,
        doneAt: x.doneAt || null,
      }));
      const planned = items.reduce((s, x) => s + (x.minutes || 0), 0),
        doneMin = items.filter(x => x.state === 'done').reduce((s, x) => s + (x.minutes || 0), 0);
      const nowItem = items.find(x => x.state === 'now');
      const left = nowItem && tm.endsAt && tm.endsAt > now ? Math.ceil((tm.endsAt - now) / 60000) : null;
      return {
        items,
        currentId: ag.currentId,
        summary: {
          items: items.length,
          done: items.filter(x => x.state === 'done').length,
          plannedMinutes: planned,
          completedMinutes: doneMin,
          currentMinutesLeft: left,
        },
        timer:
          tm.endsAt && tm.endsAt > now
            ? { label: tm.label, endsAt: tm.endsAt, secondsLeft: Math.round((tm.endsAt - now) / 1000) }
            : null,
        now,
      };
    });
  },
});
