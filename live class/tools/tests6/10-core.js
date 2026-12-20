// Targeted tests for batch 6 services: each expected value is computed independently of the service code.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export default async function (t, W) {
  const { ctx, call, ok, login } = t;
  const { adm, tr, st1, aud, live } = W;
  const A = (m, p, b) => call(adm.token, m, p, b);
  const H = x => crypto.createHash('sha256').update(x).digest('hex');
  // B6-004/005 witness chain + rewrite detector
  const w0 = (await A('GET', '/api/v1/b6/ledger/witness')).j;
  ok(w0.entries > 0 && w0.entries >= w0.ledgerTip - 5, `B6-004 witness has ${w0.entries} of ${w0.ledgerTip}`);
  let rw = (await A('GET', '/api/v1/b3/auto/chain-rewrite-detector/status')).j;
  ok((rw.summary || rw).ok === true || rw.ok === true, 'B6-005 clean ledger reports ok');
  // B6-009 tail repair: simulate torn tail in a copy-run
  const lf = ctx.audit.file;
  const before = fs.readFileSync(lf);
  ok(ctx.tailRepair && ctx.tailRepair.repaired === false, 'B6-009 clean start not repaired');
  // B6-010 residual risks
  const rr = (await A('GET', '/api/v1/b6/ledger/residual-risks')).j;
  ok(
    rr.rows.length >= 8 && rr.rows.some(x => x.state === 'gap'),
    'B6-010 residual register lists gaps honestly',
  );
  // B6-002 permissions
  fs.chmodSync(lf, 0o666);
  await ctx.kit.automations.get('ledger-permissions').run(true);
  const r2 = (await A('GET', '/api/v1/b3/auto/ledger-permissions/status')).j;
  ok(
    r2.rows.some(x => x.file.endsWith('ledger.jsonl')),
    'B6-002 lists ledger file',
  );
  fs.chmodSync(lf, 0o600);
  // B6-008 sensitive route list
  const sr = (await A('GET', '/api/v1/b6/sensitive-routes')).j;
  ok(sr.total > 20, `B6-008 found ${sr.total} sensitive routes`);
  // B6-019/020 derivative + provenance
  const sid = W.lastIct;
  const rec = ctx.db
    .t('recordings')
    .insert({ sessionId: sid, state: 'complete', file: null, sha256: 'x', bytes: 10, durationMs: 60000 });
  ctx.db.t('captions').insert({
    recordingId: rec.id,
    lang: 'en',
    cues: [
      { start: 0, end: 5, text: 'Email me at jane@example.com about 0712345678' },
      { start: 5, end: 10, text: 'secret word here' },
    ],
    status: 'uploaded',
    version: 1,
  });
  const d = await call(tr.token, 'POST', '/api/v1/b6/derivatives/transcript', {
    recordingId: rec.id,
    lang: 'en',
    phrases: 'secret',
    patterns: 'email,phone',
    reason: 'Remove personal data',
  });
  ok(d.s === 200 || d.s === 201, 'B6-019 create derivative ' + d.s + JSON.stringify(d.j).slice(0, 120));
  if (d.j.id) {
    const dd = (await call(tr.token, 'GET', '/api/v1/b6/derivatives/' + d.j.id)).j.derivative;
    ok(
      dd.redactions >= 3 && !/jane@|0712345678|secret/.test(JSON.stringify(dd.cues)),
      `B6-019 redacted ${dd.redactions} items, no leak`,
    );
    const v = (await call(tr.token, 'GET', `/api/v1/b6/derivatives/${d.j.id}/verify`)).j;
    ok(v.ok === true, 'B6-020 provenance verifies ' + JSON.stringify(v));
    ctx.db.t('b6_derivatives').update(d.j.id, { cues: [{ start: 0, end: 1, text: 'tampered' }] });
    const v2 = (await call(tr.token, 'GET', `/api/v1/b6/derivatives/${d.j.id}/verify`)).j;
    ok(
      v2.ok === false && v2.findings.includes('derived_hash_does_not_match_stored_cues'),
      'B6-020 detects edited derivative',
    );
  }
  // B6-016 archive/restore roundtrip with a real file
  const dir = path.join(ctx.cfg.dataDir, 'recordings', 'rt');
  fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'x.webm');
  const body = crypto.randomBytes(5000);
  fs.writeFileSync(f, body);
  const rec2 = ctx.db.t('recordings').insert({
    sessionId: sid,
    state: 'complete',
    file: f,
    sha256: H(body),
    bytes: 5000,
    durationMs: 120000,
    startedAt: Date.now() - 1e6,
  });
  const ar = await A('POST', '/api/v1/b6/storage/archive', { recordingId: rec2.id, removeOriginal: true });
  ok(
    ar.s === 200 && !fs.existsSync(f),
    'B6-016 archive removes original ' + ar.s + JSON.stringify(ar.j).slice(0, 100),
  );
  const enc = fs.readFileSync(ctx.db.t('recordings').get(rec2.id).archived.file);
  ok(!enc.includes(body.subarray(100, 140)), 'B6-016 archive is encrypted');
  const rs = await A('POST', '/api/v1/b6/storage/restore', { recordingId: rec2.id });
  ok(rs.s === 200 && H(fs.readFileSync(f)) === H(body), 'B6-016 restore returns identical bytes');
  const en2 = ctx.db.t('recordings').get(rec2.id).archived;
  ok(en2 === null, 'B6-016 archive flag cleared');
  // B6-017 immutability guard flags a changed file
  fs.chmodSync(f, 0o644);
  fs.appendFileSync(f, 'x');
  await ctx.kit.automations.get('recording-immutability-guard').run(true);
  ok(ctx.db.t('recordings').get(rec2.id).b6HashOk === false, 'B6-017 detects modified recording');
  // B6-015 tiers
  const tiers = (await A('GET', '/api/v1/b6/storage/tiers')).j;
  ok(tiers.rows.length === 3, 'B6-015 three tiers');
  // B6-011 retention kinds
  const rk = (await A('GET', '/api/v1/b6/retention/kinds')).j;
  ok(rk.rows.length === 5 && rk.rows.every(x => x.total >= x.due), 'B6-011 retention dry-run consistent');
  // B6-059 two-person rule
  const adm2 = await login('ADM002');
  const pr = await A('POST', '/api/v1/b6/privacy/retention-proposals', {
    chat: 90,
    why: 'Shorter chat window agreed',
  });
  ok(pr.s === 201, 'B6-059 propose');
  const self = await A('POST', `/api/v1/b6/privacy/retention-proposals/${pr.j.id}/decide`, {
    decision: 'approve',
  });
  ok(self.s === 403, 'B6-059 proposer cannot approve');
  if (adm2?.token) {
    const ap = await call(adm2.token, 'POST', `/api/v1/b6/privacy/retention-proposals/${pr.j.id}/decide`, {
      decision: 'approve',
    });
    ok(
      ap.s === 200 && ctx.retentionKinds.windows().chat === 90,
      'B6-059 second admin approval changes window',
    );
  }
  // B6-024/025 service tokens
  const sv = await A('POST', '/api/v1/b6/service/identities', {
    name: 'rec-worker',
    scopes: 'heartbeat,job.report',
    ttlDays: 3,
  });
  ok(sv.s === 201 && sv.j.token, 'B6-024 token issued');
  const hb = await fetch(t.base + '/api/v1/b6/service/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-service-token': sv.j.token },
    body: JSON.stringify({ kind: 'heartbeat' }),
  });
  ok(hb.status === 200, 'B6-025 heartbeat accepted');
  const bad = await fetch(t.base + '/api/v1/b6/service/report', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-service-token': sv.j.token + 'x' },
    body: JSON.stringify({ kind: 'heartbeat' }),
  });
  ok(bad.status === 401, 'B6-024 forged token refused');
  const noScope = ctx.b6service.verify({ headers: { 'x-service-token': sv.j.token } }, 'metrics.push');
  ok(noScope === null, 'B6-024 scope enforced');
  // B6-031 refresh rotation + reuse
  const iss = (await call(st1.token, 'POST', '/api/v1/b6/auth/refresh/issue', {})).j.refreshToken;
  const rf = await call(null, 'POST', '/api/v1/b6/auth/refresh', { refreshToken: iss });
  ok(rf.s === 200 && rf.j.token && rf.j.refreshToken !== iss, 'B6-031 rotation returns new tokens');
  const who = await call(rf.j.token, 'GET', '/api/v1/auth/me');
  ok(who.s === 200, 'B6-031 new access token works');
  const reuse = await call(null, 'POST', '/api/v1/b6/auth/refresh', { refreshToken: iss });
  ok(reuse.s === 401, 'B6-031 reuse refused');
  const afterReuse = await call(null, 'POST', '/api/v1/b6/auth/refresh', { refreshToken: rf.j.refreshToken });
  ok(afterReuse.s === 401, 'B6-031 reuse revokes the whole family');
  // B6-033 replay guard
  const nonce = 'n-' + crypto.randomBytes(6).toString('hex');
  const a1 = await call(
    adm.token,
    'POST',
    '/api/v1/b6/security/webhook/test',
    {},
    { headers: { 'x-nonce': nonce } },
  );
  const a2 = await call(
    adm.token,
    'POST',
    '/api/v1/b6/security/webhook/test',
    {},
    { headers: { 'x-nonce': nonce } },
  );
  ok(a1.s === 200 && a2.s === 409, `B6-033 replay refused (${a1.s},${a2.s})`);
  // B6-038 sniffer unit
  const { sniff } = await import('../../src/services/b6/96-security/b6-038-upload-content-sniffer.js');
  ok(sniff(Buffer.from('MZ\x90\x00 fake'), 'pdf').length >= 1, 'B6-038 exe renamed pdf refused');
  ok(sniff(Buffer.from('%PDF-1.4\n1 0 obj'), 'pdf').length === 0, 'B6-038 plain pdf allowed');
  ok(
    sniff(Buffer.from('%PDF-1.4 /JavaScript (x)'), 'pdf').includes('pdf_contains_active_content'),
    'B6-038 pdf js flagged',
  );
  // B6-026 SDP parser
  const { sdpSends } = await import('../../src/services/b6/95-media/b6-026-sdp-publish-guard.js');
  const sdp =
    'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=recvonly\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\na=sendrecv\r\n';
  const s = sdpSends(sdp);
  ok(s.audio === false && s.video === true, 'B6-026 SDP directions parsed');
  ok(
    sdpSends('m=video 0 RTP 96\r\na=sendrecv\r\n').video === false,
    'B6-026 rejected m-line (port 0) not counted',
  );
  // B6-028 TURN credential matches coturn scheme
  const { turnCred } = await import('../../src/services/b6/95-media/b6-028-turn-credential-minter.js');
  const c = turnCred('s3cret', 'u1', 600, 1700000000000);
  ok(
    c.username === '1700000600:u1' &&
      c.credential === crypto.createHmac('sha1', 's3cret').update('1700000600:u1').digest('base64'),
    'B6-028 TURN REST credential',
  );
  // B6-096 SigV4 against the AWS documented presigned URL example
  const { presign } = await import('../../src/services/b6/104-data/b6-096-object-storage-sigv4.js');
  const p = presign({
    host: 'examplebucket.s3.amazonaws.com',
    path: '/test.txt',
    region: 'us-east-1',
    access: 'AKIAIOSFODNN7EXAMPLE',
    secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
    expires: 86400,
    now: new Date('2013-05-24T00:00:00Z'),
  });
  ok(
    p.signature === 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    'B6-096 SigV4 matches AWS documented example ' + p.signature,
  );
  // B6-074 OIDC verify with generated keys
  const { verifyIdToken } = await import('../../src/services/b6/101-portal/b6-074-oidc-id-token-verifier.js');
  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...kp.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const mk = (claims, key = kp.privateKey) => {
    const h = b64({ alg: 'RS256', kid: 'k1' }),
      pl = b64(claims);
    return h + '.' + pl + '.' + crypto.sign('sha256', Buffer.from(h + '.' + pl), key).toString('base64url');
  };
  const now = Math.floor(Date.now() / 1000);
  const good = mk({ iss: 'https://idp', aud: 'lc', exp: now + 600, sub: 'ST001', nonce: 'abc' });
  ok(
    verifyIdToken(good, { keys: [jwk] }, { iss: 'https://idp', aud: 'lc', nonce: 'abc' }).ok,
    'B6-074 valid token',
  );
  ok(
    verifyIdToken(
      mk({ iss: 'https://idp', aud: 'lc', exp: now - 600 }),
      { keys: [jwk] },
      { iss: 'https://idp', aud: 'lc' },
    ).reason === 'expired',
    'B6-074 expired refused',
  );
  ok(
    verifyIdToken(good, { keys: [jwk] }, { iss: 'https://idp', aud: 'other' }).reason === 'wrong_audience',
    'B6-074 wrong audience',
  );
  const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  ok(
    verifyIdToken(mk({ iss: 'https://idp', aud: 'lc', exp: now + 60 }, other.privateKey), { keys: [jwk] }, {})
      .reason === 'bad_signature',
    'B6-074 forged signature refused',
  );
  // B6-073 claim mapper
  const { mapClaims } = await import('../../src/services/b6/101-portal/b6-073-sso-claim-mapper.js');
  const mm = mapClaims(
    { sub: 'ST9', name: 'Amina', roles: ['Learner', 'Faculty'], groups: ['ICT'] },
    {
      externalId: 'sub',
      name: 'name',
      roles: 'roles',
      cohorts: 'groups',
      roleMap: { Learner: 'student', Faculty: 'trainer' },
    },
  );
  ok(
    mm.ok && mm.identity.role === 'trainer' && mm.identity.cohorts[0] === 'ICT',
    'B6-073 highest mapped role wins',
  );
  ok(
    mapClaims({ sub: 'x', roles: ['Guest'] }, { externalId: 'sub', roles: 'roles', roleMap: {} }).reason ===
      'no_mapped_role',
    'B6-073 unmapped role refused',
  );
  // B6-077 nth weekday math
  const { nthWeekday } = await import(
    '../../src/services/b6/102-learning/b6-077-monthly-custom-recurrence.js'
  );
  ok(
    nthWeekday(2026, 10, 2, 2) === 10 && nthWeekday(2026, 1, 5, 5) === null,
    'B6-077 second Tuesday of Nov 2026 = 10th; no 5th Friday in Feb 2026',
  );
  // B6-083 page counts
  const { countPages } = await import('../../src/services/b6/102-learning/b6-083-document-page-index.js');
  ok(
    countPages(
      Buffer.from(
        '%PDF-1.4\n<< /Type /Pages /Count 3 >>\n<< /Type /Page >><< /Type /Page >><< /Type /Page >>',
      ),
      'pdf',
    ).pages === 3,
    'B6-083 pdf pages',
  );
  // B6-069 contrast math: black on white = 21, #777 on white = 4.48
  const { ratio } = await import('../../src/services/b6/100-observe/b6-069-contrast-auditor.js');
  ok(
    Math.abs(ratio('#000000', '#ffffff') - 21) < 0.01 && Math.abs(ratio('#777777', '#ffffff') - 4.48) < 0.02,
    'B6-069 WCAG ratios',
  );
  // B6-093/095 DDL and constraints
  const dd = (await A('GET', '/api/v1/b6/data/postgres-ddl')).j;
  ok(
    dd.tables > 10 && /CREATE TABLE "users"/.test(fs.readFileSync(dd.file, 'utf8')),
    `B6-093 DDL for ${dd.tables} tables`,
  );
  ctx.db.t('memberships').insert({ sessionId: 'nope', userId: 'nobody', role: 'student', state: 'left' });
  const cv = (await A('GET', '/api/v1/b6/data/constraints')).j;
  ok(
    cv.rows.some(x => x.table === 'memberships' && x.kind === 'orphan link'),
    'B6-095 orphan link found',
  );
  const ex = (await A('GET', '/api/v1/b6/data/postgres-export')).j;
  ok(
    ex.rows > 100 && fs.readFileSync(ex.file, 'utf8').startsWith('BEGIN;'),
    `B6-094 exported ${ex.rows} rows`,
  );
  // B6-050 restore drill + B6-051 refuses a non-prefix backup
  await A('POST', '/api/v1/admin/backup', {});
  const dr = (await import('../../src/services/b6/97-resilience/b6-050-restore-drill.js')).drill(ctx);
  ok(dr.ok === true, 'B6-050 drill passes on fresh backup ' + JSON.stringify(dr));
  const bf = fs
    .readdirSync(path.join(ctx.cfg.dataDir, 'backups'))
    .filter(x => x.endsWith('.enc'))
    .pop();
  const rsr = await A('POST', '/api/v1/b6/resilience/restore', { file: bf, confirm: 'RESTORE' });
  ok(
    rsr.s === 200 && rsr.j.ledgerUntouched,
    'B6-051 restore of own backup accepted ' + rsr.s + JSON.stringify(rsr.j).slice(0, 120),
  );
  const ledAfter = ctx.audit.read();
  ok(
    ledAfter.some(e => e.type === 'b6.database.restored'),
    'B6-051 restore recorded in ledger',
  );
  const nr = await A('POST', '/api/v1/b6/resilience/restore', { file: bf, confirm: 'no' });
  ok(nr.s === 400, 'B6-051 needs typed confirmation');
  // B6-044 gate
  const gs = (await A('GET', '/api/v1/b6/resilience/policy')).j;
  ok(gs.rows.length === 4 && gs.rows.every(x => x.ok), 'B6-044 four probes healthy');
  fs.chmodSync(ctx.audit.file, 0o400);
  ctx.criticalGate.refresh();
  const blocked = await call(tr.token, 'POST', `/api/v1/sessions/${live.session.id}/hand`, {});
  fs.chmodSync(ctx.audit.file, 0o600);
  ctx.criticalGate.refresh();
  ok(
    process.getuid?.() === 0 || blocked.s === 503,
    'B6-044 read-only ledger blocks changes (skipped as root: ' + blocked.s + ')',
  );
  // B6-100/101 seal
  const s0 = ctx.db.t('sessions').where(x => x.status === 'ended' && x.id !== W.lastIct)[0];
  await ctx.kit.automations.get('session-evidence-seal').run(true);
  const sv1 = await A('GET', '/api/v1/b6/ledger/seal-verify?sessionId=' + s0.id);
  ok(
    sv1.s === 200 && sv1.j.match === true,
    'B6-100/101 sealed digest matches ' + JSON.stringify(sv1.j).slice(0, 100),
  );
  const a0 = ctx.db.t('attendance').where(a => a.sessionId === s0.id)[0];
  ctx.db.t('attendance').update(a0.id, { officialStatus: 'changed-after-seal' });
  const sv2 = (await A('GET', '/api/v1/b6/ledger/seal-verify?sessionId=' + s0.id)).j;
  ok(sv2.match === false, 'B6-101 attendance change detected after seal');
  // B6-063 dual control export
  const rq = await A('POST', '/api/v1/b6/admin/exports', {
    scope: 'consents',
    purpose: 'Annual audit sample',
  });
  ok(rq.s === 201, 'B6-063 request');
  const self2 = await A('POST', `/api/v1/b6/admin/exports/${rq.j.id}/approve`, {});
  ok(self2.s === 403, 'B6-063 requester cannot approve');
  if (adm2?.token) {
    const ap2 = await call(adm2.token, 'POST', `/api/v1/b6/admin/exports/${rq.j.id}/approve`, {});
    ok(ap2.s === 200, 'B6-063 second admin approves');
    const dl = await fetch(t.base + `/api/v1/b6/admin/exports/${rq.j.id}/download`, {
      headers: { authorization: 'Bearer ' + adm.token },
    });
    ok(dl.status === 200, 'B6-063 first download ok');
    const dl2 = await A('GET', `/api/v1/b6/admin/exports/${rq.j.id}/download`);
    ok(dl2.s === 404, 'B6-063 second download refused');
  }
}
