// B9-023: classes with a technical incident on file: absent or late students who had connection gaps or disconnects get an excusal proposal for a human to approve.
import { multi, sget, act, endedOf, mine, b9t } from '../../../lib/b9.js';
const find = (ctx, r) => {
  const out = [];
  for (const s of endedOf(ctx)) {
    if (!mine(ctx, r, s)) continue;
    const inc = ctx.db
      .t('incidents')
      .where(i => i.sessionId === s.id && i.kind === 'technical' && i.status !== 'dismissed');
    if (!inc.length) continue;
    for (const a of ctx.kit.attendanceOf(s.id)) {
      const st = ctx.kit.statusOf(a);
      const c = a.computed || {};
      if (!['absent', 'late', 'left_early'].includes(st)) continue;
      if (!(c.technicalGapMs > 0 || c.disconnects > 0)) continue;
      if (ctx.db.t('att_corrections').find(x => x.attendanceId === a.id)) continue;
      out.push({ s, a, st, inc: inc.length });
    }
  }
  return out;
};
export default multi({
  id: 'incident-excusal-proposals',
  code: 'B9-023',
  group: 'attend9',
  order: 2023,
  name: 'Incident excusal proposals: students hurt by a recorded technical incident',
  summary:
    'A class with an open or resolved technical incident is checked: students marked absent, late or left early who also show a connection gap or disconnect are proposed for excusal. Students that already have a correction request are skipped. “Submit” files ordinary correction requests (status pending) that a lead or admin must still approve — nothing is excused automatically.',
  actions: [
    sget(
      'Proposals',
      '/api/v1/b9/attend/incident-excusals',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'student', label: 'Student' },
          { key: 'title', label: 'Class' },
          { key: 'status', label: 'Now' },
          { key: 'gapMin', label: 'Gap (min)' },
          { key: 'disconnects', label: 'Disconnects' },
          { key: 'incidents', label: 'Incidents' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
    act(
      'submit',
      'Submit as correction requests',
      'POST',
      '/api/v1/b9/attend/incident-excusals',
      { type: 'kv', path: 'result' },
      { who: ['trainer', 'admin'], confirm: 'File correction requests for every proposal you can see?' },
    ),
  ],
  routes(ctx) {
    const R = { need: 'any', roles: ['trainer', 'admin'] };
    ctx.route('GET', '/api/v1/b9/attend/incident-excusals', R, r => {
      const rows = find(ctx, r).map(x => ({
        student: ctx.kit.userName(x.a.userId),
        title: ctx.kit.cls(x.s).title,
        status: x.st,
        gapMin: Math.round((x.a.computed.technicalGapMs || 0) / 60000),
        disconnects: x.a.computed.disconnects || 0,
        incidents: x.inc,
      }));
      return { rows, summary: `${rows.length} proposal(s).` };
    });
    ctx.route('POST', '/api/v1/b9/attend/incident-excusals', R, r => {
      let filed = 0;
      for (const x of find(ctx, r)) {
        ctx.db.t('att_corrections').insert({
          sessionId: x.s.id,
          attendanceId: x.a.id,
          userId: x.a.userId,
          kind: 'technical',
          fromStatus: x.st,
          toStatus: 'excused',
          reason: 'Technical incident on file for this class (B9-023 proposal)',
          submittedBy: r.user.id,
          status: 'pending',
        });
        filed++;
      }
      ctx.log.audit(r, 'b9.incident_excusals_filed', { filed });
      return { result: { filed } };
    });
  },
});
