process.env.LC_LOGIN_RATE = '1000';
// process.env.LC_LOGIN_RATE = '1000';
import { boot } from '../server.js';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
const ctx = await boot({ port: 0, dataDir: path.join(os.tmpdir(), 'lc-smoke-' + Date.now()) });
const base = 'http://127.0.0.1:' + ctx.port;
let pass = 0,
  fail = 0;
const ok = (c, m) => {
  c ? pass++ : (fail++, console.log('  FAIL:', m));
};
async function call(tok, method, p, body, extra = {}) {
  const r = await fetch(base + p, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(tok ? { authorization: 'Bearer ' + tok } : {}),
      'x-nonce': crypto.randomUUID(),
      'x-ts': String(Date.now()),
      ...extra,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j = {};
  try {
    j = await r.json();
  } catch {}
  return { s: r.status, j };
}
const login = async ext =>
  (await call(null, 'POST', '/api/v1/auth/login', { externalId: ext, password: 'demo123' })).j;
const tr = await login('TR001'),
  adm = await login('ADM001'),
  aud = await login('AUD001');
const st = [];
for (let i = 1; i <= 30; i++) st.push(await login('ST' + String(i).padStart(3, '0')));
ok(tr.token && adm.token && st[0].token, 'logins');
const now = Date.now();
let r = await call(tr.token, 'POST', '/api/v1/classes', {
  title: 'Intro to ICT',
  cohortId: 'C2026-ICT',
  outcomes: ['Explain hardware', 'Use office tools'],
  startAt: now + 60000,
  endAt: now + 3600000,
  policy: { waitingRoom: 'off' },
  timetableRef: 'TT-1',
});
ok(r.s === 201, 'create class ' + r.s + JSON.stringify(r.j));
const sid = r.j.session.id,
  cid = r.j.class.id;
r = await call(tr.token, 'POST', '/api/v1/classes', {
  title: 'Clash',
  cohortId: 'C2026-ICT',
  startAt: now + 120000,
  endAt: now + 3000000,
});
ok(r.s === 409 && r.j.conflicts.length, 'conflict detected');
ctx.autoSweep();
r = await call(tr.token, 'GET', '/api/v1/sessions/' + sid);
ok(r.j.session?.status === 'open', 'auto-open ' + r.j.session?.status);
r = await call(st[29].token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
ok(r.s === 403, 'non-enrolled student denied: ' + r.s);
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/join`, {});
ok(r.s === 428, 'recording notice required');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
ok(r.j.state === 'active', 'trainer joined');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/start`, {});
ok(r.j.session?.status === 'live', 'started');
// capacity race: 25 enrolled students + trainer, limit 21
const res = await Promise.all(
  st.slice(0, 25).map(s => call(s.token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true })),
);
const admitted = res.filter(x => x.s === 200 && x.j.state === 'active').length,
  full = res.filter(x => x.s === 409 && x.j.error === 'session_full').length;
ok(admitted === 20 && full === 5, `capacity: admitted=${admitted} full=${full}`);
r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/seats`);
ok(r.j.occupied === 21 && r.j.available === 0, 'seats 21/21');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
ok(r.j.reused === true, 'reconnect reuses membership');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/media/mute/${st[1].user.id}`, {});
ok(r.s === 403, 'student cannot mute others');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'Hello <b>class</b>' });
ok(r.s === 200, 'chat');
r = await call(tr.token, 'PUT', `/api/v1/sessions/${sid}/chat/config`, { mode: 'staff_only' });
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'x' });
ok(r.s === 403, 'chat restricted');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/hand/raise`, {});
ok(r.j.queue?.length === 1, 'hand raised');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/polls`, {
  title: 'Is RAM volatile?',
  type: 'truefalse',
  correct: ['true'],
  points: 1,
  anonymous: false,
});
const pid = r.j.poll.id;
await call(tr.token, 'POST', `/api/v1/sessions/${sid}/polls/${pid}/open`, {});
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/polls/${pid}/submit`, {
  choices: ['true'],
  clientToken: 'abcdefgh1',
});
ok(r.j.receipt, 'poll submit');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/polls/${pid}/submit`, {
  choices: ['true'],
  clientToken: 'abcdefgh1',
});
ok(r.j.duplicate, 'idempotent resubmit');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/polls/${pid}/submit`, { choices: ['false'] });
ok(r.s === 409, 'duplicate rejected');
r = await call(st[0].token, 'GET', `/api/v1/sessions/${sid}/polls/${pid}/results`);
ok(r.s === 403, 'results hidden');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/wb/op`, {
  page: 'p1',
  op: {
    t: 'stroke',
    pts: [
      [1, 1],
      [5, 5],
    ],
    color: '#000',
  },
});
ok(r.j.v, 'whiteboard op');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/wb/op`, {
  page: 'p1',
  op: { t: 'text', x: 1, y: 1, text: 'hi' },
});
ok(r.s === 403, 'student whiteboard blocked');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/wb/clear`, { page: 'p1', confirm: 'nope' });
ok(r.s === 400, 'clear needs confirm');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recording/start`, {});
ok(r.j.recording?.id, 'recording started');
const rid = r.j.recording.id;
const raw = (n, b) =>
  fetch(`${base}/api/v1/sessions/${sid}/recordings/${rid}/chunks/${n}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer ' + tr.token },
    body: b,
  });
await raw(0, Buffer.from('abc'));
await raw(2, Buffer.from('ghi'));
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recording/stop`, {});
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recordings/${rid}/finalize`, {
  totalChunks: 3,
  durationMs: 1000,
});
ok(r.j.state === 'incomplete' && r.j.missing[0] === 1, 'incomplete recording flagged');
// materials
const up = await fetch(`${base}/api/v1/sessions/${sid}/materials`, {
  method: 'POST',
  headers: { authorization: 'Bearer ' + tr.token, 'x-file-name': 'notes.pdf' },
  body: Buffer.from('%PDF-1.4 test'),
});
ok(up.status === 201, 'material upload');
const bad = await fetch(`${base}/api/v1/sessions/${sid}/materials`, {
  method: 'POST',
  headers: { authorization: 'Bearer ' + tr.token, 'x-file-name': 'evil.pdf' },
  body: Buffer.from('MZ\x90 exe'),
});
ok(bad.status === 415 || bad.status === 422, 'bad upload rejected ' + bad.status);
// batch 2: quiz, incidents, library
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/quick-check`, {
  text: '2+2?',
  options: ['3', '4', '5'],
  correct: ['o2'],
});
const qz = r.j.quiz?.id;
ok(qz, 'quick check created');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/quizzes/${qz}/begin`);
ok(r.j.questions?.length === 1 && !JSON.stringify(r.j).includes('correct'), 'quiz begin hides answers');
r = await call(st[0].token, 'POST', `/api/v1/sessions/${sid}/quizzes/${qz}/submit`, {
  answers: { q1: ['o2'] },
});
ok(r.j.score === 1, 'quick check scored ' + JSON.stringify(r.j));
r = await call(st[1].token, 'POST', `/api/v1/sessions/${sid}/incidents`, {
  kind: 'technical',
  text: 'My audio keeps dropping',
});
ok(r.s === 200, 'incident reported');
r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/incidents`);
ok(r.j.incidents?.length === 1, 'incident visible to trainer');
r = await call(st[1].token, 'GET', `/api/v1/sessions/${sid}/incidents`);
ok(r.s === 403, 'incidents hidden from students');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/library-links`, {
  title: 'Evil link',
  url: 'https://evil.example.com/a',
});
ok(r.s === 403, 'unapproved library domain rejected');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/library-links`, {
  title: 'Catalogue',
  url: 'https://library.measur.ac.ke/c',
});
ok(r.s === 201, 'library link added');
// remove + replay protection
r = await call(
  tr.token,
  'POST',
  `/api/v1/sessions/${sid}/members/${st[5].user.id}/remove`,
  { reason: 'disruptive' },
  { 'x-nonce': '' },
);
ok(r.s === 400, 'privileged call without nonce rejected');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/members/${st[5].user.id}/remove`, {
  reason: 'disruptive behaviour',
});
ok(r.s === 200, 'removal ' + r.s);
r = await call(st[5].token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
ok(r.s === 403, 'removed cannot re-enter');
r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/end`, {});
ok(r.j.session?.status === 'ended', 'ended');
r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/attendance`);
ok(r.j.rows?.length >= 25 && r.j.summary, 'attendance finalised ' + JSON.stringify(r.j.summary));
r = await call(st[0].token, 'GET', '/api/v1/attendance/me');
ok(r.j.history?.length === 1, 'student own history');
r = await call(st[0].token, 'GET', `/api/v1/sessions/${sid}/attendance`);
ok(r.s === 403, 'student cannot view class attendance');
r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/end-checklist`);
ok(r.j.items?.length >= 7, 'end checklist');
const vtt =
  'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nHello class\n\n00:00:04.000 --> 00:00:06.000\nToday we cover RAM\n';
const cu = await fetch(`${base}/api/v1/sessions/${sid}/recordings/${rid}/captions`, {
  method: 'PUT',
  headers: { authorization: 'Bearer ' + tr.token, 'x-lang': 'en' },
  body: vtt,
});
ok(cu.status === 200, 'captions uploaded ' + cu.status);
r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/recordings/${rid}/transcript?q=ram`);
ok(r.j.cues?.length === 1, 'transcript search');
r = await call(tr.token, 'PATCH', `/api/v1/sessions/${sid}/recordings/${rid}/captions/cues/0`, {
  text: 'Hello, class',
});
ok(r.j.cue?.original === 'Hello class', 'caption correction keeps original');
r = await call(adm.token, 'POST', '/api/v1/admin/access-requests', {
  sessionId: sid,
  justification: 'Investigating a reported incident in this class',
});
const gid = r.j.grant?.id;
ok(gid && !ctx.breakGlass.hasGrant(adm.user.id, sid), 'no standing admin access');
r = await call(adm.token, 'POST', `/api/v1/admin/access-requests/${gid}/approve`, { minutes: 10 });
ok(r.s === 403, 'cannot self-approve');
r = await call(aud.token, 'POST', `/api/v1/admin/access-requests/${gid}/approve`, { minutes: 10 });
ok(r.s === 200 && ctx.breakGlass.hasGrant(adm.user.id, sid), 'second approver grants time-limited access');
r = await call(aud.token, 'POST', `/api/v1/admin/evidence/${sid}`, {
  purpose: 'Smoke test export for verification',
});
ok(r.j.manifest?.sections?.ledger && r.j.bundleHash, 'evidence bundle');
r = await call(st[0].token, 'POST', `/api/v1/admin/evidence/${sid}`, { purpose: 'let me have it please' });
ok(r.s === 403, 'students cannot export evidence');
const hk = { 'x-integration-key': ctx.integrationKey };
r = await call(null, 'GET', '/api/v1/integration/contract');
ok(r.s === 401, 'integration needs key');
r = await call(null, 'GET', '/api/v1/integration/contract', null, hk);
ok(r.j.version === 'v1', 'integration contract');
r = await call(null, 'POST', '/api/v1/integration/replay-authz', { externalId: 'ST001', sessionId: sid }, hk);
ok(typeof r.j.allowed === 'boolean', 'replay-authz');
r = await call(
  null,
  'POST',
  '/api/v1/integration/timetable',
  {
    ref: 'TT-9',
    cohortId: 'C2026-BUS',
    title: 'Business Math',
    startAt: new Date(Date.now() + 86400000).toISOString(),
    endAt: new Date(Date.now() + 90000000).toISOString(),
    leadExternalId: 'TR002',
  },
  hk,
);
ok(r.j.action === 'created', 'timetable import ' + JSON.stringify(r.j));
r = await call(
  null,
  'POST',
  '/api/v1/integration/timetable',
  {
    ref: 'TT-9',
    cohortId: 'C2026-BUS',
    title: 'Business Math',
    startAt: new Date(Date.now() + 2 * 86400000).toISOString(),
    endAt: new Date(Date.now() + 2 * 86400000 + 3600000).toISOString(),
    leadExternalId: 'TR002',
  },
  hk,
);
ok(r.j.action === 'conflict', 'sync conflict detected, not overwritten');
await ctx.jobsTick();
r = await call(adm.token, 'GET', '/api/v1/admin/integration/health');
ok(r.j.deliveredTotal > 0, 'portal events delivered to sink');
r = await call(adm.token, 'POST', '/api/v1/admin/backup');
ok(r.j.file, 'backup');
r = await call(adm.token, 'POST', '/api/v1/admin/backup/verify', { file: r.j.file });
ok(r.j.restorable === true, 'backup restore test');
r = await call(adm.token, 'GET', '/api/v1/admin/slo');
ok(r.j.objectives?.length === 5, 'slo');
r = await call(st[0].token, 'POST', '/api/v1/privacy/requests', { kind: 'access' });
const did = r.j.request?.id;
r = await call(adm.token, 'GET', `/api/v1/admin/privacy/requests/${did}/export`);
ok(r.s === 200 && r.j.user, 'dsr export');
import { execSync } from 'node:child_process';
let vl = 'x';
try {
  vl = execSync(`node tools/verify-ledger.js "${ctx.cfg.dataDir}"`, {
    cwd: decodeURIComponent(new URL('..', import.meta.url).pathname),
  }).toString();
} catch (e) {
  vl = e.stdout.toString();
}
ok(vl.startsWith('OK'), 'offline verifier: ' + vl.trim().slice(0, 80));
r = await call(adm.token, 'POST', '/api/v1/auth/mfa/enroll');
const sec = r.j.secret;
r = await call(adm.token, 'POST', '/api/v1/auth/mfa/confirm', { code: ctx.totp.code(sec) });
ok(r.j.enrolled, 'mfa enrolled');
r = await call(null, 'POST', '/api/v1/auth/login', { externalId: 'ADM001', password: 'demo123' });
ok(r.s === 401 && r.j.error === 'mfa_code_required', 'mfa required');
r = await call(null, 'POST', '/api/v1/auth/login', {
  externalId: 'ADM001',
  password: 'demo123',
  code: ctx.totp.code(sec),
});
ok(r.j.token, 'mfa login');
// audit ledger
r = await call(aud.token, 'POST', '/api/v1/audit/checkpoint');
ok(r.j.checkpoint, 'checkpoint');
r = await call(aud.token, 'GET', '/api/v1/audit/verify');
ok(r.j.ok === true && r.j.events > 50, 'ledger verifies ' + JSON.stringify(r.j.findings));
r = await call(adm.token, 'GET', '/api/v1/audit/verify');
ok(r.s === 403, 'admin cannot run audit verify (separation)');
import fs from 'node:fs';
const lines = fs.readFileSync(ctx.audit.file, 'utf8').split('\n');
const ev = JSON.parse(lines[10]);
ev.actorId = 'forged';
lines[10] = JSON.stringify(ev);
fs.writeFileSync(ctx.audit.file, lines.join('\n'));
r = await call(aud.token, 'GET', '/api/v1/audit/verify');
ok(r.j.ok === false && r.j.findings.some(f => f.kind === 'altered_hash'), 'tampering detected');
const idx = await fetch(base + '/');
ok(idx.status === 200, 'static index');
const js = await fetch(base + '/js/app.js');
ok(js.status === 200 && /javascript/.test(js.headers.get('content-type')), 'static js');
const reg = await (await fetch(base + '/api/v1/register')).json();
ok(reg.features.length > 100, 'register api');
console.log(`\nsmoke: ${pass} passed, ${fail} failed`);
await ctx.stop();
process.exit(fail ? 1 : 0);
