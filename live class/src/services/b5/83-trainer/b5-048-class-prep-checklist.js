// B5-048: pre-class checklist for the lead's next class: materials, agenda, outcomes, roster, capacity and a check-for-understanding item, each pass/fail with the actual numbers.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'class-prep-checklist',
  code: 'B5-048',
  group: 'trainer',
  order: 360,
  who: ['trainer', 'admin'],
  name: 'Class prep checklist: what is ready and what is missing for the next class',
  summary:
    'Pick a class (default: your next one). Checks: published materials, agenda items with minutes, learning outcomes set, a poll or quiz prepared, roster size within the participant limit, and a lead assigned. Every line shows the real count behind it.',
  actions: [
    get('Check', '/api/v1/b5/trainer/prep', tbl('checks', 'check|Check', 'ok|OK|bool', 'detail|Detail'), {
      fields: [{ name: 'sid', label: 'Class (blank = my next)', ref: 'sessions', optional: true }],
    }),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/b5/trainer/prep', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      let s = r.query.sid
        ? T('sessions').get(r.query.sid)
        : ctx.kit
            .sessionsWhere(
              x =>
                ['draft', 'scheduled'].includes(x.status) &&
                x.plannedStart > Date.now() &&
                (r.user.role === 'admin' || ctx.kit.staffIdsOf(x).includes(r.user.id)),
            )
            .sort((a, b) => a.plannedStart - b.plannedStart)[0];
      if (!s) return { checks: [], note: 'no upcoming class found' };
      ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'not_your_class');
      const k = ctx.kit.cls(s);
      const mats = T('materials').count(m => m.sessionId === s.id && m.status === 'published');
      const ag = T('sstate').get(s.id + ':agenda')?.v?.items || [];
      const agMin = ag.reduce((a, i) => a + (+i.minutes || 0), 0);
      const prep =
        T('polls').count(p => p.sessionId === s.id) + T('quizzes').count(q => q.sessionId === s.id);
      const roster = ctx.kit.rosterOf(s).length;
      const max = k.policy?.maxParticipants ?? 21;
      const checks = [
        { check: 'Published materials', ok: mats > 0, detail: `${mats} published` },
        {
          check: 'Agenda prepared',
          ok: ag.length > 0,
          detail: `${ag.length} items, ${agMin} min of ${Math.round((s.plannedEnd - s.plannedStart) / 60000)} planned`,
        },
        {
          check: 'Learning outcomes set',
          ok: (k.outcomes || []).length > 0,
          detail: `${(k.outcomes || []).length} outcomes`,
        },
        { check: 'Poll or quiz prepared', ok: prep > 0, detail: `${prep} prepared` },
        {
          check: 'Roster fits the limit',
          ok: roster > 0 && roster <= max,
          detail: `${roster} rostered, limit ${max}`,
        },
        { check: 'Lead assigned', ok: !!ctx.kit.leadIdOf(s), detail: ctx.kit.userName(ctx.kit.leadIdOf(s)) },
      ];
      return {
        class: k.title,
        startsAt: s.plannedStart,
        checks,
        ready: checks.filter(c => c.ok).length,
        of: checks.length,
      };
    });
  },
});
