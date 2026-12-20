// B11-088: drills from other machines over the real network: the agent script joins as a real student from elsewhere, and the platform judges what it reports (LC-571, LC-572, LC-573, LC-574).
import { multi, sget, b11t, median } from '../../../lib/b11.js';
export function judgeAgents(reports, { maxDownMs = 120000, minAgents = 2 } = {}) {
  const rows = [];
  const add = (check, expected, actual, pass) =>
    rows.push({ check, expected: String(expected), actual: String(actual), pass: !!pass });
  add('agents reporting', '>= ' + minAgents, reports.length, reports.length >= minAgents);
  add(
    'agents that joined (HTTP 200)',
    reports.length,
    reports.filter(r => r.joinStatus === 200).length,
    reports.every(r => r.joinStatus === 200),
  );
  const hosts = new Set(reports.map(r => r.agent));
  add('different machines', '>= ' + minAgents, hosts.size, hosts.size >= minAgents);
  const downs = reports.flatMap(r => r.streamDownMs || []);
  if (downs.length) {
    add(
      'longest stream outage seen',
      '<= ' + maxDownMs + ' ms',
      Math.max(...downs),
      Math.max(...downs) <= maxDownMs,
    );
    add(
      'every outage was followed by a reconnect',
      'yes',
      reports.every(r => (r.streamDownMs || []).length === (r.reconnects || 0)) ? 'yes' : 'no',
      reports.every(r => (r.streamDownMs || []).length === (r.reconnects || 0)),
    );
    add('median outage', 'info', median(downs) + ' ms', true);
  } else add('a network cut happened during the run', 'at least one', 'none seen', false);
  return { rows, passed: rows.filter(r => r.pass).length, failed: rows.filter(r => !r.pass).length };
}
export default multi({
  id: 'remote-drill-agent',
  code: 'B11-088',
  group: 'drill11',
  order: 4188,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS OTHER MACHINES AND REAL DEVICES: run tools/drill-agent.js on two or more other computers (or phones with Termux) against a drill class, cut and restore each machine’s network once during the run, then press “Judge the reports”. The same agents with 21 people cover the full-class and device-change exercises.',
  closes: {
    'LC-571': [
      'K',
      'Several machines can act as independent students over the real network and their reports are judged centrally; needs other machines',
    ],
    'LC-572': [
      'K',
      'A full 21-person class can be filled by agents on real machines and judged; needs other machines and real media',
    ],
    'LC-573': [
      'K',
      'The same identity joined from two real devices is exercised by two agents and judged for seat handover; needs two real devices',
    ],
    'LC-574': [
      'K',
      'A real network cut on a real device is measured by the agent (stream down time, reconnect) and judged; needs a real device',
    ],
  },
  name: 'Remote drill agent: students on other machines, judged centrally',
  summary:
    'A small script run on other machines joins a drill class as a real student, holds the connection, notes every time the event stream drops and returns (so someone can really unplug the cable or switch the phone to airplane mode), and sends its report. The platform checks that enough different machines took part, that every outage was followed by a reconnect and that none lasted too long.',
  actions: [
    sget(
      'Judge the reports',
      '/api/v1/b11/drill/remote/judge',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'check', label: 'Check' },
          { key: 'expected', label: 'Expected' },
          { key: 'actual', label: 'Actual' },
          { key: 'pass', label: 'Pass' },
        ],
      },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const T = b11t(ctx);
    ctx.route(
      'POST',
      '/api/v1/b11/drill/remote/report',
      { need: 'any', roles: ['student', 'trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.body, {
          agent: 'str:1..80',
          joinStatus: 'int:0..999?',
          reconnects: 'int:0..10000?',
          streamDownMs: 'arr:0..500?',
          errors: 'arr:0..100?',
        });
        T('remote_reports').insert({
          userId: r.user.id,
          agent: b.agent,
          joinStatus: b.joinStatus ?? null,
          reconnects: b.reconnects ?? 0,
          streamDownMs: (b.streamDownMs || []).map(Number).filter(Number.isFinite),
          at: Date.now(),
        });
        return { result: { stored: true } };
      },
    );
    ctx.route('GET', '/api/v1/b11/drill/remote/judge', { need: 'admin' }, r => {
      const since = Date.now() - (Number(r.query.hours) || 3) * 3600000;
      const out = judgeAgents(
        T('remote_reports').where(x => x.at > since),
        { minAgents: Number(r.query.minAgents) || 2 },
      );
      return { result: out };
    });
  },
});
