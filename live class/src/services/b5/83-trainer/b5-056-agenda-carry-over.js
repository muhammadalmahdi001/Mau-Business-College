// B5-056: copies the unfinished agenda items of the previous class in the same series into this class's agenda, once, without duplicating titles.
import { svc, act, kv } from '../../../lib/b5.js';
export default svc({
  id: 'agenda-carry-over',
  code: 'B5-056',
  group: 'trainer',
  scope: 'session',
  order: 368,
  who: ['staff'],
  name: 'Agenda carry-over: unfinished items from the last class of the series',
  summary:
    'Finds the latest ended class of the same series (same class record) before this one, takes every agenda item not marked done and adds it here flagged “carried over”, skipping titles already present. Refuses on ended or cancelled classes. Written to the audit ledger.',
  actions: [
    act('carry', 'Carry over unfinished items', 'POST', '/api/v1/sessions/:sid/b5/agenda-carry', kv(), {
      confirm: 'Add unfinished agenda items from the previous class?',
    }),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('POST', '/api/v1/sessions/:sid/b5/agenda-carry', { need: 'staff' }, r => {
      const s = r.session;
      ctx.kit.need(['draft', 'scheduled', 'live'].includes(s.status), 409, 'class_not_open_for_planning');
      const prev = T('sessions')
        .where(
          x =>
            x.classId === s.classId &&
            x.id !== s.id &&
            x.status === 'ended' &&
            x.plannedStart < s.plannedStart,
        )
        .sort((a, b) => b.plannedStart - a.plannedStart)[0];
      ctx.kit.need(prev, 404, 'no_previous_class_in_series');
      const left = (T('sstate').get(prev.id + ':agenda')?.v?.items || []).filter(i => !i.done);
      const ag = ctx.sstate(s.id, 'agenda', { items: [], currentId: null });
      const have = new Set(ag.items.map(i => String(i.title).trim().toLowerCase()));
      let added = 0;
      for (const i of left) {
        if (have.has(String(i.title).trim().toLowerCase())) continue;
        ag.items.push({
          id: ctx.uid('ag'),
          title: i.title,
          minutes: i.minutes || 5,
          done: false,
          carriedFrom: prev.id,
        });
        added++;
      }
      ctx.save();
      ctx.log.audit(r, 'b5.agenda.carry', { from: prev.id, added });
      if (added) ctx.rt.publish(s.id, 'agenda.update', { items: ag.items, currentId: ag.currentId });
      return { from: prev.id, candidates: left.length, added, skippedDuplicates: left.length - added };
    });
  },
});
