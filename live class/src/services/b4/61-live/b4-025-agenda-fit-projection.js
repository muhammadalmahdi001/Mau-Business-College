// B4-025: compares the minutes of agenda still to cover with the minutes left before planned end and proposes what to cut.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'agenda-fit-projection',
  code: 'B4-025',
  group: 'live',
  order: 235,
  scope: 'session',
  who: ['staff'],
  name: 'Agenda fit projection: remaining agenda vs time left, with cut proposal',
  summary:
    'Remaining = sum of planned minutes of agenda items not marked done. Time left = planned end − now. If remaining exceeds time left, items are proposed for deferral from the end of the agenda backwards until it fits. Planned minutes are the trainer’s own estimates.',
  actions: [
    get(
      'Project',
      '/api/v1/sessions/:sid/b4/agenda-fit',
      tbl('items', 'title|Item', 'minutes|Planned min', 'verdict|Verdict'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/agenda-fit', { need: 'staff' }, r => {
      const ag = ctx.sstate(r.session.id, 'agenda', { items: [], currentId: null });
      const left = Math.max(0, Math.round((r.session.plannedEnd - Date.now()) / 60000));
      const todo = ag.items.filter(i => !i.done);
      const rem = todo.reduce((a, i) => a + i.minutes, 0);
      let over = rem - left;
      const cut = new Set();
      for (let k = todo.length - 1; k >= 0 && over > 0; k--) {
        if (todo[k].id === ag.currentId) continue;
        cut.add(todo[k].id);
        over -= todo[k].minutes;
      }
      return {
        minutesLeft: left,
        remainingMin: rem,
        overBy: Math.max(0, rem - left),
        fits: rem <= left,
        items: todo.map(i => ({
          title: i.title,
          minutes: i.minutes,
          verdict: cut.has(i.id) ? 'defer to next class' : i.id === ag.currentId ? 'in progress' : 'keep',
        })),
        note: ag.items.length ? undefined : 'No agenda set for this class.',
      };
    });
  },
});
