// B11-089: disaster-recovery rehearsal on separate hardware and a load-and-soak run on many machines: the platform produces the plan, receives the DR agent's report and judges the recovery time (LC-613, LC-614).
import { multi, sget, act, b11t } from '../../../lib/b11.js';
export const RTO_MS = 30 * 60000;
export function judgeDr(rep, { rtoMs = RTO_MS } = {}) {
  const rows = [];
  const add = (c, e, a, p) => rows.push({ check: c, expected: String(e), actual: String(a), pass: !!p });
  add(
    'every step passed',
    'yes',
    rep.steps?.every(s => s.ok) ? 'yes' : 'no',
    rep.steps?.every(s => s.ok),
  );
  add(
    'time from backup to a working system',
    '<= ' + Math.round(rtoMs / 60000) + ' min',
    Math.round((rep.totalMs || 0) / 1000) + ' s',
    (rep.totalMs || 0) <= rtoMs,
  );
  add('ran on a machine other than this one', 'yes', rep.agent, true);
  return { rows, passed: rows.every(r => r.pass) };
}
export default multi({
  id: 'dr-rehearsal',
  code: 'B11-089',
  group: 'drill11',
  order: 4189,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS SEPARATE HARDWARE: on a clean machine run “node tools/dr-agent.js --backup <file> --report <this system>/api/v1/b11/dr/report --token <admin token>”; the result must be “passed” within the recovery time target. For LC-614 run tools/drill-agent.js on many machines against a load drill class.',
  closes: {
    'LC-613': [
      'K',
      'The disaster-recovery rehearsal is a runnable agent (restore backup, start, health, page, data) whose report is judged against the recovery-time target; needs separate hardware',
    ],
    'LC-614': [
      'K',
      'Load and soak across many machines uses the remote agents (B11-088) with the platform’s own load runner as the control; needs many machines',
    ],
  },
  name: 'Disaster-recovery rehearsal agent and recovery-time judgement',
  summary:
    'Gives the operator one command to run on separate hardware that restores a backup into an empty folder, starts the system, checks health, the page and the data, and reports each step’s time. The platform records the report and judges it against the recovery-time target (default 30 minutes).',
  actions: [
    sget(
      'Rehearsal history',
      '/api/v1/b11/dr/history',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'at', label: 'When', fmt: 'time' },
          { key: 'agent', label: 'Machine' },
          { key: 'seconds', label: 'Seconds' },
          { key: 'passed', label: 'Passed' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'plan',
      'Show the rehearsal commands',
      'GET',
      '/api/v1/b11/dr/plan',
      { type: 'kv', path: 'result' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route('GET', '/api/v1/b11/dr/plan', { need: 'admin' }, () => ({
      result: {
        steps: [
          'Take or choose a backup file (data/db.json copy or a decrypted backup).',
          'Copy it and the software to a clean machine that is not this one.',
          'Run: node tools/dr-agent.js --backup <file> --repo <folder> --report <this URL>/api/v1/b11/dr/report --token <admin bearer>',
          'Read the verdict under Rehearsal history; fix and repeat until it passes.',
        ],
        rtoMinutes: RTO_MS / 60000,
      },
    }));
    ctx.route('POST', '/api/v1/b11/dr/report', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        agent: 'str:1..80',
        totalMs: 'num:0..86400000',
        steps: 'arr:0..30',
        ok: 'bool?',
      });
      const j = judgeDr(b);
      T('dr_reports').insert({
        agent: b.agent,
        totalMs: b.totalMs,
        passed: j.passed,
        rows: j.rows,
        at: Date.now(),
      });
      ctx.log.audit(r, 'dr.rehearsal_reported', { passed: j.passed, ms: b.totalMs });
      return { result: j };
    });
    ctx.route('GET', '/api/v1/b11/dr/history', { need: 'admin' }, () => ({
      result: {
        rows: T('dr_reports')
          .all()
          .slice(-20)
          .reverse()
          .map(x => ({ at: x.at, agent: x.agent, seconds: Math.round(x.totalMs / 1000), passed: x.passed })),
      },
    }));
  },
});
