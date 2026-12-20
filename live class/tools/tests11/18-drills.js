// Tests for B11-082..089: the drills are run for real, and the judging functions of the device drills are tested.
import { judgeAgents } from '../../src/services/b11/518-drills/b11-088-remote-drill-agent.js';
import { judgeDr } from '../../src/services/b11/518-drills/b11-089-dr-rehearsal.js';
import { judgeCrash } from '../../src/services/b11/518-drills/b11-087-recorder-crash-drill.js';
import { fakeSmtp, subj } from '../../src/services/b11/518-drills/b11-083-smtp-outage-drill.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1, tr, live } = W;
  const run = async (p, label, code) => {
    const t0 = Date.now();
    const r = await call(adm.token, 'POST', '/api/v1/b11/drill/' + p, {});
    const rows = r.j.rows || r.j.result?.rows || [];
    const failed = rows.filter(x => x.pass === false);
    ok(
      r.s === 200 && rows.length >= 4 && failed.length === 0,
      `${code} ${label} (${rows.length} checks, ${Math.round(Date.now() - t0)} ms)${failed.length ? ' FAILED: ' + failed.map(f => f.check + ' → ' + f.actual).join('; ') : ''}`,
    );
    return rows;
  };
  await run('reconnect-race', 'the reconnection-race drill passes at full capacity', 'B11-082');
  await run('smtp-outage', 'the real SMTP outage drill passes', 'B11-083');
  await run('full-disk', 'the real full-disk drill passes', 'B11-084');
  await run('failover', 'the failover rehearsal passes with a second process', 'B11-085');
  const r = await call(st1.token, 'POST', '/api/v1/b11/drill/reconnect-race', {});
  ok(r.s === 403, 'B11-082 students cannot run drills');
  ok(subj('Subject: =?UTF-8?B?RFJJTEwgbWFpbA==?=\r\n') === 'DRILL mail', 'B11-083 subject decoding helper');
  // device-bound drills: judging logic
  ok(
    judgeAgents([
      { agent: 'a', joinStatus: 200, reconnects: 1, streamDownMs: [8000] },
      { agent: 'b', joinStatus: 200, reconnects: 1, streamDownMs: [30000] },
    ]).failed === 0 &&
      judgeAgents([{ agent: 'a', joinStatus: 200, reconnects: 0, streamDownMs: [] }]).failed >= 2 &&
      judgeAgents([
        { agent: 'a', joinStatus: 200, reconnects: 0, streamDownMs: [5000] },
        { agent: 'b', joinStatus: 200, reconnects: 1, streamDownMs: [200000] },
      ]).failed >= 2,
    'B11-088 judging: two machines with recovered outages pass; one machine, no cut, a stuck reconnect or an over-long outage fail',
  );
  const post = await call(st1.token, 'POST', '/api/v1/b11/drill/remote/report', {
    agent: 'laptop-1',
    joinStatus: 200,
    reconnects: 1,
    streamDownMs: [9000],
  });
  await call(tr.token, 'POST', '/api/v1/b11/drill/remote/report', {
    agent: 'phone-1',
    joinStatus: 200,
    reconnects: 1,
    streamDownMs: [22000],
  });
  const j = await call(adm.token, 'GET', '/api/v1/b11/drill/remote/judge');
  ok(
    post.s === 200 && j.j.result.failed === 0 && j.j.result.rows.length >= 5,
    'B11-088 reports from two machines are stored and judged centrally',
  );
  ok(
    judgeDr({ agent: 'x', totalMs: 600000, steps: [{ ok: true }, { ok: true }] }).passed &&
      !judgeDr({ agent: 'x', totalMs: 3600000, steps: [{ ok: true }] }).passed &&
      !judgeDr({ agent: 'x', totalMs: 1000, steps: [{ ok: false }] }).passed,
    'B11-089 recovery-time judging: fast and complete passes; slow or failed does not',
  );
  const rep = await call(adm.token, 'POST', '/api/v1/b11/dr/report', {
    agent: 'dr-box',
    totalMs: 120000,
    steps: [{ name: 's', ok: true, ms: 1 }],
    ok: true,
  });
  ok(rep.s === 200 && rep.j.result.passed, 'B11-089 an agent report is judged');
  const h = await call(adm.token, 'GET', '/api/v1/b11/dr/history');
  ok(
    h.j.result.rows[0].agent === 'dr-box' && h.j.result.rows[0].seconds === 120,
    'B11-089 the history lists the rehearsal',
  );
  ok(
    judgeCrash({ chunksBefore: 5, chunksAfter: 6, recordingState: 'recording', finalizedWithGap: false })
      .passed &&
      !judgeCrash({ chunksBefore: 5, chunksAfter: 2, recordingState: 'recording' }).passed &&
      !judgeCrash({ chunksBefore: 5, chunksAfter: 5, recordingState: 'complete', finalizedWithGap: false })
        .passed,
    'B11-087 crash judging: kept chunks and no silent “complete”',
  );
  const sidv = live.session.id;
  const rr = await call(tr.token, 'POST', `/api/v1/sessions/${sidv}/b11/recorder-crash`, {
    recordingId: 'none',
    chunksBefore: 1,
  });
  ok(rr.s === 404, 'B11-087 an unknown recording is refused');
  const mc = await call(adm.token, 'GET', '/api/v1/b11/drill/media-crash');
  ok(mc.s === 200 && mc.j.result.watching === false, 'B11-086 the media-crash watcher reports idle');
  const rm = fakeSmtp();
  ok(typeof rm.server.listen === 'function', 'B11-083 the stand-in SMTP server is reusable');
  void ctx;
}
