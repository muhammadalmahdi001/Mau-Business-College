// Tests for B11-054..069, 081 (security, privacy, operations).
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import http from 'node:http';
import { dkimSign, dkimVerify } from '../../src/services/b11/516-secure/b11-054-email-dkim.js';
import { normalizeOrigin } from '../../src/services/b11/516-secure/b11-058-origin-allowlist.js';
import {
  effective,
  validateMatrix,
  FLOOR,
  CAPS,
} from '../../src/services/b11/516-secure/b11-059-role-matrix.js';
import {
  buildOpenApi,
  schemaFromSource,
} from '../../src/services/b11/516-secure/b11-060-openapi-generator.js';
import { render, lint } from '../../src/services/b11/516-secure/b11-061-template-approval.js';
import { validateOverlay, drift } from '../../src/services/b11/516-secure/b11-062-environment-profiles.js';
import { buildPackage } from '../../src/services/b11/516-secure/b11-063-breach-package.js';
import { decide } from '../../src/services/b11/516-secure/b11-064-recording-consent.js';
import { inCidr, classify } from '../../src/services/b11/516-secure/b11-066-endpoint-resolver.js';
import { assess } from '../../src/services/b11/516-secure/b11-067-node-security-check.js';
import { deploy, hashTree } from '../../src/services/b11/516-secure/b11-069-release-deploy.js';
import { SCHEMAS, compile } from '../../src/services/b11/517-storage/b11-081-request-schemas.js';
import { diffContracts, guideMarkdown } from '../../src/services/b11/516-secure/b11-095-api-change-guide.js';
import { checkRpc, RateWindow } from '../../src/services/b11/516-secure/b11-057-ws-duplex.js';
import { clamPing } from '../../src/services/b11/516-secure/b11-055-av-golive-check.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1, st2, tr, live } = W;
  const sid = live.session.id;
  // DKIM
  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const msg = [
    'From: a@x.org',
    'To: b@y.org',
    'Subject: Hello',
    'Date: Mon, 1 Jan 2030 00:00:00 GMT',
    'MIME-Version: 1.0',
    '',
    'Body line  with   spaces.',
    '',
  ].join('\r\n');
  const signed = dkimSign(msg, {
    domain: 'x.org',
    selector: 's1',
    privateKeyPem: kp.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  });
  ok(dkimVerify(signed, kp.publicKey).ok, 'B11-054 a DKIM-signed message verifies with the public key');
  ok(
    !dkimVerify(signed.replace('Hello', 'Hullo'), kp.publicKey).ok &&
      dkimVerify(signed.replace('Body line', 'Bad line'), kp.publicKey).why === 'body_hash_mismatch',
    'B11-054 a changed header or body breaks the signature',
  );
  ok(
    dkimVerify(signed.replace('Body line  with   spaces.', 'Body line with spaces.'), kp.publicKey).ok,
    'B11-054 whitespace changes in transit are tolerated (relaxed canonicalisation)',
  );
  let r = await call(adm.token, 'POST', '/api/v1/b11/mail/check', {});
  ok(r.s === 200 && r.j.result.rows[0].name.includes('SMTP'), 'B11-054 the mail setup check runs');
  process.env.LC_DKIM_DOMAIN = 'x.org';
  process.env.LC_DKIM_SELECTOR = 's9';
  r = await call(adm.token, 'POST', '/api/v1/b11/mail/dkim-keygen', {});
  ok(
    r.s === 200 &&
      /^v=DKIM1; k=rsa; p=/.test(r.j.result.dnsValue) &&
      fs.existsSync(r.j.result.keyFile) &&
      (fs.statSync(r.j.result.keyFile).mode & 0o077) === 0,
    'B11-054 key generation gives the DNS record and a private key file only the owner can read',
  );
  process.env.LC_DKIM_KEY_FILE = r.j.result.keyFile;
  ok(
    /^DKIM-Signature:/.test(ctx.b11.dkim.sign(msg)),
    'B11-054 the sender signs outgoing mail when configured',
  );
  delete process.env.LC_DKIM_DOMAIN;
  delete process.env.LC_DKIM_KEY_FILE;
  // SMTP path with DKIM end to end through the real sender
  const { fakeSmtp } = await import('../../src/services/b11/518-drills/b11-083-smtp-outage-drill.js');
  const smtp = fakeSmtp();
  await new Promise(x => smtp.server.listen(0, '127.0.0.1', x));
  Object.assign(process.env, {
    LC_SMTP_HOST: '127.0.0.1',
    LC_SMTP_PORT: String(smtp.server.address().port),
    LC_DKIM_DOMAIN: 'x.org',
    LC_DKIM_SELECTOR: 's9',
    LC_DKIM_KEY_FILE:
      process.env.LC_DKIM_KEY_FILE ||
      (await call(adm.token, 'POST', '/api/v1/b11/mail/dkim-keygen', {})).j.result.keyFile,
  });
  const u = ctx.identity.ensure('ST015');
  const job = ctx.jobs.enqueue('email', {
    to: 'ST015@example.org',
    subject: 'Signed hello',
    preview: 'hello body',
    from: 'no-reply@x.org',
  });
  await ctx.jobsTick();
  ok(
    ctx.db.t('jobs').get(job.id).status === 'done' &&
      smtp.got.length === 1 &&
      /DKIM-Signature: v=1; a=rsa-sha256; c=relaxed\/relaxed; d=x\.org; s=s9/.test(smtp.got[0]),
    'B11-054 a real e-mail job goes out through SMTP carrying the DKIM signature',
  );
  smtp.server.close();
  for (const k of ['LC_SMTP_HOST', 'LC_SMTP_PORT', 'LC_DKIM_DOMAIN', 'LC_DKIM_SELECTOR', 'LC_DKIM_KEY_FILE'])
    delete process.env[k];
  void u;
  // antivirus go-live against a stand-in daemon, and the real upload route (B6-039)
  const clamd = net.createServer(s => {
    let buf = Buffer.alloc(0);
    s.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (buf.toString('latin1').startsWith('zPING')) {
        s.end('PONG\0');
        return;
      }
      if (buf.toString('latin1').startsWith('zINSTREAM') && buf.subarray(-4).equals(Buffer.alloc(4))) {
        s.end(
          buf.toString('latin1').includes('EICAR') || buf.toString('latin1').includes('FAKEVIRUS')
            ? 'stream: Win.Test.EICAR_HDB-1 FOUND\0'
            : 'stream: OK\0',
        );
      }
    });
  });
  await new Promise(x => clamd.listen(0, '127.0.0.1', x));
  process.env.LC_CLAMD_HOST = '127.0.0.1';
  process.env.LC_CLAMD_PORT = String(clamd.address().port);
  ok(
    (await clamPing({ host: '127.0.0.1', port: clamd.address().port })).ok,
    'B11-055 the daemon answers PING',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/av/check', {});
  ok(
    r.s === 200 && r.j.result.rows.every(x => x.ok),
    'B11-055 the go-live check passes against a daemon that behaves',
  );
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/materials`, Buffer.from('%PDF-1.4 FAKEVIRUS'), {
    rawBody: true,
    headers: { 'x-file-name': 'bad.pdf', 'content-type': 'application/octet-stream' },
  });
  ok(r.s === 422, 'B11-055 an upload the scanner flags is refused with 422 (existing B6-039 path)');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/materials`, Buffer.from('%PDF-1.4 clean'), {
    rawBody: true,
    headers: { 'x-file-name': 'ok.pdf', 'content-type': 'application/octet-stream' },
  });
  ok(r.s === 201, 'B11-055 a clean upload is accepted');
  delete process.env.LC_CLAMD_HOST;
  delete process.env.LC_CLAMD_PORT;
  clamd.close();
  // origins
  ok(
    normalizeOrigin('https://portal.example.ac.ke/').ok &&
      !normalizeOrigin('https://*.example.org').ok &&
      !normalizeOrigin('https://a.org/path').ok &&
      !normalizeOrigin('http://a.org').ok &&
      normalizeOrigin('http://localhost:3000').ok &&
      !normalizeOrigin('https://u:p@a.org').ok &&
      !normalizeOrigin('javascript:alert(1)').ok,
    'B11-058 only bare https origins are accepted',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/origins', { origin: 'https://portal.example.ac.ke' });
  ok(
    r.s === 200 &&
      ctx.b11.originAllowed('https://portal.example.ac.ke') &&
      !ctx.b11.originAllowed('https://evil.example'),
    'B11-058 an added origin is allowed immediately and others are not',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/origins', { origin: 'https://*.evil.org' });
  ok(r.s === 400, 'B11-058 a wildcard is refused');
  r = await call(adm.token, 'DELETE', '/api/v1/b11/origins', { origin: 'https://portal.example.ac.ke' });
  ok(!ctx.b11.originAllowed('https://portal.example.ac.ke'), 'B11-058 an origin can be removed');
  // role matrix
  const eff = effective({ 'recording.control': ['student'], 'chat.send': ['lead'] });
  ok(
    eff['recording.control'].includes('lead') &&
      eff['recording.control'].includes('admin') &&
      !eff['chat.send'].includes('student'),
    'B11-059 the floor keeps lead and admin on recording control even if removed',
  );
  ok(
    validateMatrix({ 'nope.cap': ['lead'] }).length === 1 &&
      validateMatrix({ 'chat.send': ['wizard'] }).length === 1 &&
      validateMatrix({ 'chat.send': ['lead'] }).length === 0,
    'B11-059 unknown capabilities and roles are refused',
  );
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'hello before' });
  ok(r.s === 200 || r.s === 201, 'B11-059 students can chat by default');
  r = await call(adm.token, 'PUT', '/api/v1/b11/roles/matrix', {
    matrix: { 'chat.send': ['lead', 'co', 'admin'] },
  });
  ok(r.s === 200, 'B11-059 the administrator removes chat from students');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'hello after' });
  ok(
    r.s === 403 && r.j.error === 'capability_not_granted' && r.j.capability === 'chat.send',
    'B11-059 the change is enforced on the route with the capability named',
  );
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'trainer can still chat' });
  ok(r.s === 200 || r.s === 201, 'B11-059 the trainer is unaffected');
  r = await call(adm.token, 'PUT', '/api/v1/b11/roles/matrix', {
    matrix: { 'recording.control': ['student'] },
  });
  r = await call(adm.token, 'GET', '/api/v1/b11/roles/matrix');
  ok(
    r.j.result.matrix['recording.control'].includes('lead') &&
      r.j.result.matrix['recording.control'].includes('student'),
    'B11-059 an attempt to remove the floor leaves it in place',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/roles/matrix');
  ok(r.s === 403, 'B11-059 students cannot read the matrix');
  r = await call(adm.token, 'POST', '/api/v1/b11/roles/matrix/reset', {});
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/chat`, { text: 'back again' });
  ok(r.s === 200 || r.s === 201, 'B11-059 reset restores the defaults');
  ok(
    CAPS.length === 11 && Object.keys(FLOOR).length === 3,
    'B11-059 eleven capabilities, three with a floor',
  );
  // OpenAPI
  const doc = buildOpenApi(ctx.routeTable);
  ok(
    doc.openapi === '3.1.0' && Object.keys(doc.paths).length > 300,
    'B11-060 the document covers the route table',
  );
  const op = doc.paths['/api/v1/b11/origins'].post;
  ok(
    op.requestBody.content['application/json'].schema.required.includes('origin') &&
      op.requestBody.content['application/json'].schema.properties.origin.minLength === 8 &&
      op.security &&
      op.parameters.length === 0,
    'B11-060 request fields, limits and security come from the route’s own validation',
  );
  const pth = doc.paths['/api/v1/sessions/{sid}/b11/pin'].put;
  ok(
    pth.parameters[0].name === 'sid' && pth.parameters[0].in === 'path',
    'B11-060 path parameters are listed',
  );
  ok(
    schemaFromSource(r =>
      ctx.validate(r.body, { n: 'int:1..5', e: 'enum:a|b?' }),
    ).properties.e.enum.join() === 'a,b',
    'B11-060 enum and range specs become schema keywords',
  );
  r = await call(null, 'GET', '/api/v1/openapi.json');
  ok(r.s === 200 && r.j.openapi === '3.1.0', 'B11-060 the document is served without sign-in');
  r = await call(adm.token, 'GET', '/api/v1/b11/openapi/summary');
  ok(r.j.result.withRequestSchema > 100, 'B11-060 over a hundred operations carry a request schema');
  // templates
  ok(
    render('Class {{title}} starts in {{ minutes }} minutes {{unknown}}') ===
      'Class Computer Systems starts in 15 minutes ⟦unknown⟧' &&
      lint('t', 'Go to https://x.org {{nope}} <b>hi</b>').length === 3,
    'B11-061 preview fills placeholders; lint finds unknown placeholders, links and HTML',
  );
  const tpl = Object.keys(ctx.db.t('kv').get('templates').v)[0];
  r = await call(adm.token, 'POST', '/api/v1/b11/templates/propose', {
    type: tpl,
    title: 'Class {{title}} soon',
    body: 'Starts in {{minutes}} minutes in {{room}}.',
  });
  ok(
    r.s === 200 && r.j.result.state === 'pending' && /Computer Systems soon/.test(r.j.result.preview.title),
    'B11-061 a clean proposal is pending with a preview',
  );
  const pid = r.j.result.id;
  r = await call(adm.token, 'POST', `/api/v1/b11/templates/proposals/${pid}/decide`, { approve: true });
  ok(
    r.s === 403 && r.j.error === 'second_person_required',
    'B11-061 the proposer cannot approve their own change',
  );
  const adm2 = await t.login('AUD001');
  r = await call(adm.token, 'POST', '/api/v1/b11/templates/propose', {
    type: tpl,
    title: 'x {{bad}}',
    body: 'yyy',
  });
  ok(
    r.j.result.state === 'blocked' && r.j.result.issues.length === 1,
    'B11-061 a proposal with an unknown placeholder is blocked',
  );
  ctx.db.t('b11_template_proposals').update(pid, { proposedBy: 'someone-else' });
  const before = ctx.db.t('kv').get('templates').v[tpl].v;
  r = await call(adm.token, 'POST', `/api/v1/b11/templates/proposals/${pid}/decide`, { approve: true });
  ok(
    r.j.result.state === 'applied' &&
      ctx.db.t('kv').get('templates').v[tpl].v === before + 1 &&
      ctx.db.t('kv').get('templates').v[tpl].title === 'Class {{title}} soon',
    'B11-061 a second person approves and the live wording changes with a new version',
  );
  void adm2;
  // profiles
  ok(
    validateOverlay({ libraryDomains: ['a'] }, { libraryDomains: [] }).length === 0 &&
      validateOverlay({ nope: 1 }, {}).length === 1 &&
      validateOverlay({ a: 'x' }, { a: 1 }).length === 1 &&
      drift({ a: 1, b: 2 }, { a: 1, b: 3, c: 1 }).length === 2,
    'B11-062 overlays are checked against the real settings keys and types; drift is listed',
  );
  r = await call(adm.token, 'PUT', '/api/v1/b11/profiles/staging', {
    overlay: { libraryDomains: ['staging.example'] },
  });
  ok(r.s === 200, 'B11-062 a profile overlay is saved');
  r = await call(adm.token, 'PUT', '/api/v1/b11/profiles/staging', { overlay: { notASetting: 1 } });
  ok(r.s === 422, 'B11-062 an unknown setting is refused');
  r = await call(adm.token, 'PUT', '/api/v1/b11/profiles/production', {
    overlay: { mfaRequiredRoles: ['student'] },
  });
  ok(r.s === 422, 'B11-062 production must keep MFA for administrators');
  r = await call(adm.token, 'GET', '/api/v1/b11/profiles/drift?a=staging&b=production');
  ok(r.j.result.rows.length === 1, 'B11-062 drift between staging and production is shown');
  // breach package
  const inc = {
    id: 'i1',
    text: 'A laptop with class lists was lost.',
    discoveredAt: Date.now() - 80 * 3600000,
    affected: 40,
    categories: 'names, e-mail',
    consequences: 'phishing',
    measures: 'passwords reset',
  };
  const pk = buildPackage(inc, { org: 'MEASUR', dpo: 'dpo@x.org' });
  ok(
    pk.overdue &&
      pk.hoursLeft < 0 &&
      pk.missing.length === 1 &&
      /Date the regulator/.test(pk.missing[0]) &&
      /laptop/.test(pk.subjectNotice) &&
      pk.timeline.length === 2,
    'B11-063 the package shows the missed deadline, the one missing field and a notice for people',
  );
  ok(
    buildPackage({ ...inc, notifiedAt: Date.now(), discoveredAt: Date.now() }, { dpo: 'd' }).ready,
    'B11-063 a complete record is ready to send',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/privacy/breach-package/none');
  ok(r.s === 404, 'B11-063 an unknown incident is not found');
  // consent decision
  ok(
    decide({ mode: 'acknowledge', body: {} }).needed === false &&
      decide({ mode: 'consent', body: {} }).needed === true &&
      decide({ mode: 'consent', body: { recordingConsent: 'no' } }).decision === 'no' &&
      decide({ mode: 'consent', body: {}, existing: { decision: 'yes' } }).decision === 'yes',
    'B11-064 consent mode asks for a yes or no unless already given',
  );
  r = await call(adm.token, 'PUT', '/api/v1/b11/privacy/consent-mode', { mode: 'consent' });
  ok(r.s === 200, 'B11-064 the administrator switches consent mode on');
  const cls2 = ctx.db.t('classes').get(ctx.db.t('sessions').get(sid).classId);
  const prevPol = cls2.policy.recording;
  cls2.policy.recording = 'optional';
  cls2.policy.lateMin = 240;
  const stud = await t.login('ST010');
  r = await call(stud.token, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
  ok(
    r.s === 428 && r.j.error === 'recording_consent_required',
    'B11-064 joining without an answer is asked for consent',
  );
  r = await call(stud.token, 'POST', `/api/v1/sessions/${sid}/join`, {
    ackRecording: true,
    recordingConsent: 'no',
  });
  ok(r.s === 200, 'B11-064 a student who says no can still join');
  const su = ctx.identity.ensure('ST010');
  ok(
    ctx.media.state(sid).perms[su.id]?.mic === false && ctx.media.state(sid).perms[su.id]?.cam === false,
    'B11-064 a student who says no joins with microphone and camera off',
  );
  r = await call(stud.token, 'POST', `/api/v1/sessions/${sid}/b11/recording-consent`, { decision: 'yes' });
  ok(
    r.s === 200 && ctx.media.can(sid, su.id, 'student', 'mic') && ctx.media.can(sid, su.id, 'student', 'cam'),
    'B11-064 changing the answer to yes lifts the restriction',
  );
  r = await call(stud.token, 'POST', `/api/v1/sessions/${sid}/b11/recording-consent`, { decision: 'no' });
  ok(
    !ctx.media.can(sid, su.id, 'student', 'mic') && !ctx.media.can(sid, su.id, 'student', 'cam'),
    'B11-064 withdrawing consent switches camera and microphone off again',
  );
  await call(adm.token, 'PUT', '/api/v1/b11/privacy/consent-mode', { mode: 'acknowledge' });
  cls2.policy.recording = prevPol;
  // endpoints
  ok(
    inCidr('10.1.2.3', '10.0.0.0/8') &&
      !inCidr('11.1.2.3', '10.0.0.0/8') &&
      inCidr('41.89.5.5', '41.89.0.0/16') &&
      inCidr('1.2.3.4', '0.0.0.0/0') &&
      classify('192.168.1.5', []).private &&
      classify('41.89.1.1', [{ cidr: '41.89.0.0/16', region: 'KE' }]).region === 'KE' &&
      classify('8.8.8.8', []).region === 'unknown',
    'B11-066 address ranges and region lookup',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/privacy/region-table', {
    cidr: '127.0.0.0/8',
    region: 'ke',
  });
  ok(r.s === 200, 'B11-066 the administrator adds an address range');
  r = await call(adm.token, 'POST', '/api/v1/b11/privacy/region-table', {
    cidr: 'not a range',
    region: 'KE',
  });
  ok(r.s === 400, 'B11-066 a bad range is refused');
  process.env.LC_SMTP_HOST = 'localhost';
  r = await call(adm.token, 'GET', '/api/v1/b11/privacy/endpoints');
  const row = r.j.result.rows.find(x => x.purpose.includes('SMTP'));
  ok(
    row && /127\.0\.0\.1|::1/.test(row.addresses) && row.allowed,
    'B11-066 a name is resolved to real addresses, placed in a region and judged against the allowed regions',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/privacy/endpoints?allow=XX');
  ok(
    r.j.result.rows.find(x => x.purpose.includes('SMTP')).allowed === false,
    'B11-066 an endpoint in a region that is not allowed is flagged',
  );
  delete process.env.LC_SMTP_HOST;
  // node security
  const idx = [
    { version: 'v22.1.0', security: false },
    { version: 'v22.2.0', security: true },
    { version: 'v22.3.0', security: false },
    { version: 'v20.9.0', security: true },
  ];
  ok(
    assess(idx, 'v22.1.0').securityReleasesMissed.join() === 'v22.2.0' &&
      !assess(idx, 'v22.1.0').ok &&
      assess(idx, 'v22.3.0').ok &&
      assess(idx, 'v18.0.0').known === false,
    'B11-067 missed security releases are found by major version',
  );
  const nodeIdx = http.createServer((q, s) => {
    s.writeHead(200, { 'content-type': 'application/json' });
    s.end(
      JSON.stringify([
        { version: process.version.replace(/\.\d+\.\d+$/, '.0.0'), security: false },
        { version: process.version.replace(/\.\d+\.\d+$/, '.999.0'), security: true },
      ]),
    );
  });
  await new Promise(x => nodeIdx.listen(0, '127.0.0.1', x));
  process.env.LC_NODE_INDEX_URL = `http://127.0.0.1:${nodeIdx.address().port}/`;
  r = await call(adm.token, 'GET', '/api/v1/b11/security/node');
  ok(
    r.j.result.checked && r.j.result.ok === false && r.j.result.behind,
    'B11-067 the route fetches the index and reports the missed security release',
  );
  delete process.env.LC_NODE_INDEX_URL;
  nodeIdx.close();
  // deploy
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-deploy-'));
  const mk = (n, bad) => {
    const d = path.join(root, 'stage-' + n);
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'v.txt'), n);
    if (bad) fs.writeFileSync(path.join(d, 'BAD'), '1');
    return d;
  };
  let restarts = 0;
  const cur = () => path.basename(fs.readlinkSync(path.join(root, 'live', 'current')));
  fs.mkdirSync(path.join(root, 'live'));
  const common = {
    root: path.join(root, 'live'),
    restart: async () => {
      restarts++;
      return { ok: true };
    },
  };
  const health = () => (fs.existsSync(path.join(root, 'live', 'current', 'BAD')) ? false : true);
  let o1 = await deploy({ ...common, stagedDir: mk('1'), id: 'r1', health });
  ok(
    o1.ok && cur() === 'r1' && o1.previous === null,
    'B11-069 the first release is deployed and becomes current',
  );
  o1 = await deploy({ ...common, stagedDir: mk('2'), id: 'r2', health });
  ok(o1.ok && cur() === 'r2' && o1.previous === 'r1', 'B11-069 the second release replaces it atomically');
  const rs = restarts;
  const o3 = await deploy({ ...common, stagedDir: mk('3', true), id: 'r3', health, tries: 2 });
  ok(
    !o3.ok && o3.rolledBack && cur() === 'r2' && restarts === rs + 2 && o3.reason === 'unhealthy_after_start',
    'B11-069 an unhealthy release is rolled back to the previous one and restarted',
  );
  const o4 = await deploy({
    ...common,
    stagedDir: mk('4'),
    id: 'r4',
    health,
    restart: async () => ({ ok: false }),
  });
  ok(
    !o4.ok && o4.reason === 'restart_failed' && cur() === 'r2',
    'B11-069 a release that cannot restart is rolled back',
  );
  let dup = null;
  try {
    await deploy({ ...common, stagedDir: mk('5'), id: 'r2', health });
  } catch (e) {
    dup = e.message;
  }
  ok(dup === 'release_exists', 'B11-069 a release id cannot be reused');
  ok(
    hashTree(path.join(root, 'stage-1')) === hashTree(path.join(root, 'live', 'releases', 'r1')) &&
      hashTree(path.join(root, 'stage-1')) !== hashTree(path.join(root, 'stage-2')),
    'B11-069 the content hash identifies a release',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/deploy', { id: 'zzz', staged: 'x' });
  ok(r.s === 501, 'B11-069 the route refuses to run until the host is configured');
  fs.rmSync(root, { recursive: true, force: true });
  // websocket duplex rules
  ok(
    checkRpc(
      { id: '1', method: 'POST', path: `/api/v1/sessions/${sid}/b11/speaker/level`, body: { level: 0.3 } },
      sid,
    ).ok &&
      !checkRpc({ id: '1', path: `/api/v1/sessions/other/b11/speaker/level` }, sid).ok &&
      !checkRpc({ id: '1', method: 'POST', path: `/api/v1/sessions/${sid}/end` }, sid).ok &&
      !checkRpc({ id: '1', method: 'POST', path: `/api/v1/sessions/${sid}/media/signal?x=1` }, sid).ok &&
      !checkRpc(
        {
          id: '1',
          method: 'POST',
          path: `/api/v1/sessions/${sid}/b11/quality`,
          body: { x: 'a'.repeat(30000) },
        },
        sid,
      ).ok &&
      !checkRpc({ method: 'POST' }, sid).ok,
    'B11-057 only whitelisted signalling paths of the same class and small bodies are accepted',
  );
  const rw = new RateWindow(3, 1000);
  ok(
    rw.hit(0) && rw.hit(1) && rw.hit(2) && !rw.hit(3) && rw.hit(1500),
    'B11-057 the per-connection rate limit closes a flood and recovers',
  );
  // request schemas
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/pause`, { reason: 'x'.repeat(400) });
  ok(r.s === 400, 'B11-081 an over-long reason is refused before the handler runs');
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/pause`, { reason: 'short break' });
  ok(r.s === 200, 'B11-081 a valid body still works');
  await call(tr.token, 'POST', `/api/v1/sessions/${sid}/resume`, {});
  r = await call(adm.token, 'POST', '/api/v1/b8/comms/bounces', { address: 'a@b.org', kind: 'sometimes' });
  ok(r.s === 400, 'B11-081 a wrong enum value is refused');
  r = await call(adm.token, 'POST', '/api/v1/b8/secure/lockouts/unlock', {});
  ok(r.s === 400, 'B11-081 a missing required field is refused');
  ok(
    Object.keys(SCHEMAS).length === 29 &&
      compile('POST /api/v1/sessions/:sid/end').re.test('/api/v1/sessions/s_1/end'),
    'B11-081 29 routes have declared schemas',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/validation/schemas');
  ok(r.j.result.covered === 29, 'B11-081 the coverage list is served');
  // API change control
  const mkDoc = ops => ({
    paths: Object.fromEntries(
      Object.entries(ops).map(([k, v]) => {
        const [m, p] = k.split(' ');
        return [p, { [m.toLowerCase()]: v }];
      }),
    ),
  });
  const body = (props, req) => ({
    requestBody: {
      content: { 'application/json': { schema: { type: 'object', properties: props, required: req } } },
    },
    'x-need': 'any',
    security: [{ bearer: [] }],
  });
  const d1 = mkDoc({
      'POST /a': body(
        {
          name: { type: 'string', maxLength: 100 },
          kind: { type: 'string', enum: ['x', 'y'] },
          n: { type: 'integer', minimum: 1 },
        },
        ['name'],
      ),
      'GET /gone': { 'x-need': 'any' },
    }),
    d2 = mkDoc({
      'POST /a': body(
        {
          name: { type: 'string', maxLength: 50 },
          kind: { type: 'string', enum: ['x'] },
          n: { type: 'string' },
          extra: { type: 'string' },
        },
        ['name', 'extra'],
      ),
      'GET /new': { 'x-need': 'any' },
    });
  const dd = diffContracts(d1, d2);
  const txt = dd.breaking.map(b => b.change).join('|');
  ok(
    !dd.safe &&
      /“extra” is now required/.test(txt) &&
      /limited to 50/.test(txt) &&
      /value “y” of “kind” was removed/.test(txt) &&
      /changed type integer → string/.test(txt) &&
      /operation was removed/.test(txt) &&
      dd.added.join() === 'GET /new',
    'B11-095 the diff finds required, tightened, removed and retyped fields and removed operations',
  );
  ok(
    diffContracts(d1, d1).safe &&
      diffContracts(
        d1,
        mkDoc({
          'POST /a': body(
            {
              name: { type: 'string', maxLength: 100 },
              kind: { type: 'string', enum: ['x', 'y'] },
              n: { type: 'integer', minimum: 1 },
              more: { type: 'string' },
            },
            ['name'],
          ),
          'GET /gone': { 'x-need': 'any' },
        }),
      ).safe,
    'B11-095 identical contracts and a new optional field are safe',
  );
  ok(
    /\*\*\d+ breaking change/.test(guideMarkdown(dd, '1', '2')) &&
      /## New operations/.test(guideMarkdown(dd, '1', '2')),
    'B11-095 the migration guide is written in Markdown',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/api/diff');
  ok(r.s === 404, 'B11-095 comparing with no snapshot says to save one');
  r = await call(adm.token, 'POST', '/api/v1/b11/api/snapshots', { label: 'rel-1' });
  ok(r.s === 200 && r.j.result.operations > 300, 'B11-095 a snapshot of the live contract is saved');
  r = await call(adm.token, 'POST', '/api/v1/b11/api/snapshots', { label: 'rel-1' });
  ok(r.s === 409, 'B11-095 a label cannot be reused');
  r = await call(adm.token, 'GET', '/api/v1/b11/api/diff');
  ok(
    r.s === 200 && r.j.result.safe && r.j.result.addedCount === 0,
    'B11-095 the unchanged system compares as safe',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/api/diff?format=markdown');
  ok(
    /# API migration guide: rel-1/.test(r.j.result.markdown),
    'B11-095 the guide can be downloaded as Markdown',
  );
}
