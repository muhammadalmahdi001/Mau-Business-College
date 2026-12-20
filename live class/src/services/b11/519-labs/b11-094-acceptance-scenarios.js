// B11-094: the stakeholders' own business scenarios are written as steps, approved, and run against the live system, so acceptance is decided by their rules (LC-616).
import { multi, sget, act, b11t, tokenFor, selfCall } from '../../../lib/b11.js';
export function validateScenario(s) {
  const errs = [];
  if (!s.title || s.title.length < 5) errs.push('title too short');
  if (!Array.isArray(s.steps) || !s.steps.length || s.steps.length > 30) errs.push('1 to 30 steps');
  for (const [i, st] of (s.steps || []).entries()) {
    if (!/^(ST|TR|ADM|AUD)\d{3}$/.test(st.as || ''))
      errs.push(`step ${i + 1}: “as” must be a demo person like ST001`);
    if (!['GET', 'POST', 'PUT', 'DELETE'].includes(st.method)) errs.push(`step ${i + 1}: bad method`);
    if (!/^\/api\/v1\//.test(st.path || '') || st.path.includes('..'))
      errs.push(`step ${i + 1}: path must start with /api/v1/`);
    if (!Number.isInteger(st.expectStatus)) errs.push(`step ${i + 1}: expectStatus required`);
    if (/\/(admin\/reset|b7\/drill|b9\/proof|b11\/drill)/.test(st.path || ''))
      errs.push(`step ${i + 1}: drills and resets cannot be scenario steps`);
  }
  return errs;
}
export const pick = (obj, p) => p.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
export default multi({
  id: 'acceptance-scenarios',
  code: 'B11-094',
  group: 'lab11',
  order: 4194,
  who: ['admin'],
  st: 'B',
  limit:
    'The scenarios are only as good as the business rules the stakeholders write; the college must supply them.',
  closes: {
    'LC-616': [
      'B',
      'Stakeholder scenarios are entered as steps with expected statuses and fields, approved by a second person, and run against the live system with a pass/fail record; the generated acceptance script (B9-118) covers the technical routes',
    ],
  },
  name: 'Stakeholder acceptance scenarios: write, approve, run',
  summary:
    'The college writes its own acceptance rules as short scenarios (“as student ST001, join the class, expect 200; as trainer TR001, mute everyone, expect 200”) with the status and fields expected. A second administrator approves each scenario; approved ones run against the live system at any time and every run is recorded.',
  actions: [
    sget(
      'Scenarios',
      '/api/v1/b11/acceptance/scenarios',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'title', label: 'Scenario' },
          { key: 'state', label: 'State' },
          { key: 'steps', label: 'Steps' },
          { key: 'lastResult', label: 'Last run' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'run',
      'Run all approved scenarios',
      'POST',
      '/api/v1/b11/acceptance/run',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'scenario', label: 'Scenario' },
          { key: 'step', label: 'Step' },
          { key: 'expected', label: 'Expected' },
          { key: 'actual', label: 'Actual' },
          { key: 'pass', label: 'Pass' },
        ],
      },
      { who: ['admin'], confirm: 'Run the approved scenarios against this system now?' },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('GET', '/api/v1/b11/acceptance/scenarios', { need: 'admin' }, () => ({
      result: {
        rows: T('acceptance')
          .all()
          .map(s => ({
            id: s.id,
            title: s.title,
            state: s.state,
            steps: s.steps.length,
            lastResult: s.lastResult ?? 'never run',
          })),
      },
    }));
    ctx.route('POST', '/api/v1/b11/acceptance/scenarios', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, { title: 'str:5..120', steps: 'arr:1..30', owner: 'str:0..80?' });
      const errs = validateScenario(b);
      if (errs.length) throw new ctx.HttpError(422, 'scenario_invalid', { errors: errs });
      return {
        result: T('acceptance').insert({
          title: b.title,
          owner: b.owner || null,
          steps: b.steps,
          state: 'proposed',
          proposedBy: r.user.id,
        }),
      };
    });
    ctx.route('POST', '/api/v1/b11/acceptance/scenarios/:id/approve', { need: 'admin' }, r => {
      const s = T('acceptance').get(r.params.id);
      if (!s) throw new ctx.HttpError(404, 'not_found');
      if (s.proposedBy === r.user.id) throw new ctx.HttpError(403, 'second_person_required');
      T('acceptance').update(s.id, { state: 'approved', approvedBy: r.user.id });
      ctx.log.audit(r, 'acceptance.approved', { id: s.id });
      return { result: { state: 'approved' } };
    });
    ctx.route('POST', '/api/v1/b11/acceptance/run', { need: 'admin' }, async r => {
      const rows = [];
      for (const s of T('acceptance').where(x => x.state === 'approved')) {
        let ok = true;
        for (const [i, st] of s.steps.entries()) {
          const tok = tokenFor(ctx, st.as);
          const res = tok
            ? await selfCall(ctx, tok, st.method, st.path, st.body || undefined)
            : { status: 0, body: null };
          let pass = res.status === st.expectStatus;
          let actual = String(res.status);
          if (pass && st.expectField) {
            const v = pick(res.body, st.expectField.path);
            pass =
              st.expectField.equals === undefined
                ? v !== undefined
                : JSON.stringify(v) === JSON.stringify(st.expectField.equals);
            actual += ' / ' + String(JSON.stringify(v)).slice(0, 40);
          }
          rows.push({
            scenario: s.title,
            step: i + 1,
            expected: String(st.expectStatus) + (st.expectField ? ' + ' + st.expectField.path : ''),
            actual,
            pass,
          });
          ok = ok && pass;
          if (!pass) break;
        }
        T('acceptance').update(s.id, { lastResult: ok ? 'passed' : 'FAILED', lastRunAt: Date.now() });
      }
      ctx.log.audit(r, 'acceptance.run', { steps: rows.length, failed: rows.filter(x => !x.pass).length });
      return { result: { rows, passed: rows.every(x => x.pass) } };
    });
  },
});
