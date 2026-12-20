// B3-014: detects a class whose lead never arrived, alerts staff/admin with ranked substitutes and (optionally) assigns the top candidate.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 10, autoAssign: false };
export default {
  id: 'lead-no-show-guard',
  order: 112,
  group: 'autopilot',
  codes: {
    'B3-014': [
      'B',
      'Lead no-show guard: alert + ranked substitutes + optional automatic substitute assignment',
    ],
  },
  ui: autoUi('lead-no-show-guard', {
    title: 'Lead no-show guard',
    summary:
      'If the lead has not been admitted N minutes after the planned start it alerts staff and admins and ranks substitutes. With auto-assign on it appoints the top-ranked free trainer and records it in the ledger.',
    def: DEF,
    labels: { afterMin: 'Minutes after planned start', autoAssign: 'Auto-assign top substitute' },
    rows: 'noShows',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'plannedStart', label: 'Planned', fmt: 'time' },
      { key: 'lateMin', label: 'Minutes late' },
      { key: 'best', label: 'Best substitute' },
    ],
  }),
  init(ctx) {
    const T = n => ctx.db.t(n);
    const noShows = c => {
      const now = Date.now();
      return ctx.kit
        .sessionsWhere(
          s =>
            ['scheduled', 'open', 'live'].includes(s.status) &&
            now > s.plannedStart + c.afterMin * 60000 &&
            now < s.plannedEnd,
        )
        .filter(s => {
          const lead = ctx.kit.leadIdOf(s);
          return !T('mevents').find(e => e.sessionId === s.id && e.userId === lead && e.type === 'admitted');
        });
    };
    const { cfg } = ctx.kit.auto('lead-no-show-guard', DEF, {
      ranges: { afterMin: '1..120' },
      title: 'Lead no-show guard',
      every: [
        30000,
        c => {
          let alerted = 0,
            assigned = 0;
          for (const s of noShows(c)) {
            const { candidates } = ctx.b3.substitutes?.rank(s) || { candidates: [] };
            const best = candidates[0];
            const al = ctx.kit.alert({
              kind: 'lead.no_show',
              key: 'noshow:' + s.id,
              severity: 'critical',
              sessionId: s.id,
              alsoAdmins: true,
              ttlMs: 6 * 3600000,
              text: `${ctx.kit.cls(s).title}: lead ${ctx.kit.userName(ctx.kit.leadIdOf(s))} has not joined ${c.afterMin}+ min after start.${best ? ' Best substitute: ' + best.name + '.' : ' No free eligible substitute.'}`,
            });
            if (!al.duplicate) alerted++;
            if (
              c.autoAssign &&
              best &&
              !s.substituteLeadId &&
              !T('substitutions').find(x => x.sessionId === s.id && x.status === 'approved')
            ) {
              T('substitutions').insert({
                sessionId: s.id,
                substituteId: best.userId,
                requestedBy: 'system',
                reason: 'lead_no_show',
                status: 'approved',
                approvedBy: 'system',
                approvedAt: Date.now(),
              });
              T('sessions').update(s.id, { substituteLeadId: best.userId });
              ctx.kit.audit(
                'substitute.auto_assigned',
                { substituteId: best.userId, score: best.score },
                { sessionId: s.id, targetId: best.userId },
              );
              ctx.notify([best.userId], {
                type: 'smart.substitute',
                title: 'You are covering a class',
                body: `You have been assigned to lead ${ctx.kit.cls(s).title} right now.`,
                sessionId: s.id,
                dedupeKey: 'sub:' + s.id + best.userId,
              });
              assigned++;
            }
          }
          return { alerted, assigned };
        },
      ],
      extra: (r, c) => ({
        noShows: noShows(c)
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            ...ctx.kit.sessionBrief(s),
            lateMin: Math.round((Date.now() - s.plannedStart) / 60000),
            best: ctx.b3.substitutes?.rank(s).candidates[0]?.name || null,
          })),
      }),
    });
  },
};
