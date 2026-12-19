// B5-053: one-page briefing for a substitute lead: class facts, roster size, students most in need of attention, agenda, materials, last recap and the latest announcements.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'substitute-handover-pack',
  code: 'B5-053',
  group: 'trainer',
  scope: 'session',
  order: 365,
  who: ['staff'],
  name: 'Substitute handover pack: everything a stand-in needs, assembled from live data',
  summary:
    'Assembles class title and outcomes, start time, roster size, the five highest rescue-score students, the agenda, published materials, the most recent recap of the same class and the last three announcements. Read-only; nothing is typed in by hand.',
  actions: [get('Build pack', '/api/v1/sessions/:sid/b5/handover', kv(), { auto: true })],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/sessions/:sid/b5/handover', { need: 'staff' }, r => {
      const s = r.session,
        k = r.cls;
      const prev = T('sessions')
        .where(x => x.classId === k.id && x.id !== s.id && x.status === 'ended')
        .sort((a, b) => b.plannedStart - a.plannedStart)[0];
      const recap = prev ? T('b5_recaps').find(x => x.sessionId === prev.id) : null;
      const ag = T('sstate').get(s.id + ':agenda')?.v?.items || [];
      return {
        class: {
          title: k.title,
          cohortId: k.cohortId,
          outcomes: k.outcomes || [],
          startsAt: s.plannedStart,
          endsAt: s.plannedEnd,
          lead: ctx.kit.userName(ctx.kit.leadIdOf(s)),
          substitute: s.substituteLeadId ? ctx.kit.userName(s.substituteLeadId) : null,
        },
        rosterSize: ctx.kit.rosterOf(s).length,
        needAttention: (ctx.b3.b5rescue?.(k.cohortId) || [])
          .slice(0, 5)
          .map(x => ({ name: x.name, score: x.score, reasons: x.reasons })),
        agenda: ag.map(i => `${i.title} (${i.minutes || '?'} min)`),
        materials: T('materials')
          .where(m => m.sessionId === s.id && m.status === 'published')
          .map(m => m.title),
        lastRecap: recap
          ? {
              title: recap.title,
              agendaDone: recap.agendaDone,
              outcomes: recap.outcomes,
              answered: recap.answered,
            }
          : null,
        lastAnnouncements: T('chat')
          .where(c => c.sessionId === (prev?.id || s.id) && c.kind === 'announce' && !c.deleted)
          .sort((a, b) => b.ts - a.ts)
          .slice(0, 3)
          .map(c => String(c.text).slice(0, 120)),
      };
    });
  },
});
