// B9-051: how many people have turned off e-mail or muted notification types, and which types are muted most.
import { rpt } from '../../../lib/b9.js';
export default rpt({
  id: 'mute-coverage',
  code: 'B9-051',
  group: 'comms9',
  order: 2051,
  who: ['admin'],
  path: '/api/v1/b9/comms/mute-coverage',
  name: 'Mute coverage: who has switched notifications off, and which types',
  summary:
    'Reads every notification preference. Shows the number of people with e-mail off, the number with at least one muted type, and a ranking of muted types. Mandatory types (cancellations, reschedules, dispute decisions) are not mutable and are marked so no one thinks they can be silenced.',
  cols: [
    { key: 'type', label: 'Muted type' },
    { key: 'people', label: 'People' },
    { key: 'mandatory', label: 'Mandatory (cannot be muted)' },
  ],
  run(ctx) {
    const MAND = ['session.cancelled', 'session.rescheduled', 'attendance.dispute.decision'];
    const P = ctx.db.t('notif_prefs').all();
    const m = new Map();
    for (const p of P) for (const t of p.muted || []) m.set(t, (m.get(t) || 0) + 1);
    const rows = [...m]
      .map(([t, n]) => ({ type: t, people: n, mandatory: MAND.includes(t) ? 'yes (still delivered)' : 'no' }))
      .sort((a, b) => b.people - a.people);
    return {
      rows,
      emailOff: P.filter(p => p.email === false).length,
      withMutes: P.filter(p => (p.muted || []).length).length,
      people: P.length,
      summary: `${P.length} preference record(s); ${P.filter(p => p.email === false).length} with e-mail off, ${P.filter(p => (p.muted || []).length).length} with muted types.`,
    };
  },
});
