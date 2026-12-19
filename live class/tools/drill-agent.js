#!/usr/bin/env node
// Remote drill agent (batch 11, B11-088): run on other machines (or a phone's Termux) to join a drill class as real students over the real network and measure reconnection.
//   node tools/drill-agent.js --url https://class.example.ac.ke --session <sid> --token <bearer> --report <platform-url>/api/v1/b11/drill/remote/report --hold 120
// While it runs, cut that machine's network (unplug, airplane mode) and restore it: the agent records how long the event stream was down and when the seat came back.
const arg = k => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const url = arg('url'),
  sid = arg('session'),
  token = arg('token'),
  report = arg('report'),
  hold = +(arg('hold') || 120) * 1000,
  name = arg('name') || (await import('node:os')).hostname();
if (!url || !sid || !token) {
  console.error('usage: --url --session --token [--report] [--hold seconds] [--name]');
  process.exit(2);
}
const H = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
const nonce = () => ({
  'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
  'x-ts': String(Date.now()),
});
const post = (p, b) =>
  fetch(url + p, { method: 'POST', headers: { ...H, ...nonce() }, body: JSON.stringify(b || {}) });
const log = { agent: name, joinedAt: null, streamDownMs: [], reconnects: 0, errors: [] };
let downSince = null;
(async () => {
  const j = await post(`/api/v1/sessions/${sid}/join`, { ackRecording: true, deviceId: 'agent-' + name });
  log.joinedAt = Date.now();
  log.joinStatus = j.status;
  if (!j.ok) {
    log.errors.push('join_' + j.status);
    return finish();
  }
  const t0 = Date.now();
  while (Date.now() - t0 < hold) {
    try {
      const res = await fetch(`${url}/api/v1/sessions/${sid}/events`, {
        headers: { ...H, accept: 'text/event-stream' },
      });
      if (downSince) {
        log.streamDownMs.push(Date.now() - downSince);
        downSince = null;
        log.reconnects++;
        const rc = await post(`/api/v1/sessions/${sid}/reconnect`, {});
        log.lastReconnectStatus = rc.status;
      }
      const rd = res.body.getReader();
      for (;;) {
        const { done } = await rd.read();
        if (done || Date.now() - t0 > hold) break;
      }
    } catch (e) {
      downSince ??= Date.now();
      log.errors.push(String(e.message).slice(0, 60));
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  finish();
})();
async function finish() {
  try {
    await post(`/api/v1/sessions/${sid}/leave`, {});
  } catch {}
  log.endedAt = Date.now();
  console.log(JSON.stringify(log, null, 1));
  if (report) {
    try {
      await fetch(report, { method: 'POST', headers: { ...H, ...nonce() }, body: JSON.stringify(log) });
    } catch {}
  }
  process.exit(0);
}
