// Targeted tests for B7-079..B7-088 (communication and security). Outside services are replaced by local fakes that check what they receive.
import http from 'node:http';
import crypto from 'node:crypto';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, st2, live } = W;
  const A = (m, p, b, x) => call(adm.token, m, p, b, x),
    R = (m, p, b, x) => call(tr.token, m, p, b, x);
  const T = n => ctx.db.t(n);
  const run = id => ctx.kit.automations.get(id).run(true);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const b64u = b => Buffer.from(b).toString('base64url');
  const fake = handler =>
    new Promise(res => {
      const hits = [];
      const s = http.createServer((q, r) => {
        const chunks = [];
        q.on('data', c => chunks.push(c));
        q.on('end', () => {
          const body = Buffer.concat(chunks);
          hits.push({ url: q.url, headers: q.headers, body });
          handler(q, r, body, hits.length);
        });
      });
      s.listen(0, '127.0.0.1', () => res({ s, hits, base: 'http://127.0.0.1:' + s.address().port }));
    });
  // B7-079 web push
  const { encryptPush, decryptPush } = await import('../../src/services/b7/120-comms/b7-079-web-push.js');
  const ua = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const jw = ua.publicKey.export({ format: 'jwk' });
  const uaRaw = Buffer.concat([
    Buffer.from([4]),
    Buffer.from(jw.x, 'base64url'),
    Buffer.from(jw.y, 'base64url'),
  ]);
  const auth = crypto.randomBytes(16);
  const msg = JSON.stringify({ title: 'Class cancelled ✓', body: 'x'.repeat(900) });
  const enc = encryptPush(msg, b64u(uaRaw), b64u(auth));
  ok(
    decryptPush(enc, ua.privateKey, uaRaw, b64u(auth)) === msg,
    'B7-079 aes128gcm payload decrypts with an independent receiver implementation',
  );
  ok(
    enc[20] === 65 && enc.readUInt32BE(16) === 4096,
    'B7-079 header layout: salt, record size 4096, 65-byte key id',
  );
  let tamper = Buffer.from(enc);
  tamper[tamper.length - 3] ^= 1;
  let bad = false;
  try {
    decryptPush(tamper, ua.privateKey, uaRaw, b64u(auth));
  } catch {
    bad = true;
  }
  ok(bad, 'B7-079 altered ciphertext fails authentication');
  const push = await fake((q, r, body, n) => {
    r.statusCode = q.url.includes('gone') ? 410 : 201;
    r.end();
  });
  const ptok = ctx.auth.issue(T('users').get(ctx.identity.ensure('ST004').id));
  const key = (await call(null, 'GET', '/api/v1/b7/push/key')).j.publicKey;
  ok(Buffer.from(key, 'base64url').length === 65, 'B7-079 VAPID public key is a 65-byte P-256 point');
  const sub = await call(ptok, 'POST', '/api/v1/b7/push/subscribe', {
    endpoint: push.base + '/push/abc',
    p256dh: b64u(uaRaw),
    auth: b64u(auth),
  });
  ok(sub.s === 201, 'B7-079 subscription stored');
  ok(
    (
      await call(ptok, 'POST', '/api/v1/b7/push/subscribe', {
        endpoint: 'http://evil.example.com/x',
        p256dh: b64u(uaRaw),
        auth: b64u(auth),
      })
    ).s === 400,
    'B7-079 non-https endpoint refused',
  );
  const tp = await call(ptok, 'POST', '/api/v1/b7/push/test', {});
  ok(tp.j.delivered === 1 && push.hits.length === 1, 'B7-079 test push delivered to the fake push service');
  const h = push.hits[0];
  const mAuth = /^vapid t=([^,]+), k=(.+)$/.exec(h.headers.authorization);
  ok(
    !!mAuth && mAuth[2] === key && h.headers['content-encoding'] === 'aes128gcm' && h.headers.ttl === '3600',
    'B7-079 request carries the VAPID header and aes128gcm',
  );
  const [jh, jb, js] = mAuth[1].split('.');
  const claims = JSON.parse(Buffer.from(jb, 'base64url'));
  const kb = Buffer.from(key, 'base64url');
  const vpub = crypto.createPublicKey({
    key: { kty: 'EC', crv: 'P-256', x: b64u(kb.subarray(1, 33)), y: b64u(kb.subarray(33, 65)) },
    format: 'jwk',
  });
  ok(
    crypto.verify(
      'sha256',
      Buffer.from(jh + '.' + jb),
      { key: vpub, dsaEncoding: 'ieee-p1363' },
      Buffer.from(js, 'base64url'),
    ) &&
      claims.aud === push.base &&
      claims.exp > Date.now() / 1000 &&
      /^mailto:/.test(claims.sub),
    'B7-079 VAPID JWT verifies (ES256), audience is the push origin',
  );
  const stRow = T('b7_push_subs')
    .all()
    .find(s => s.endpoint.endsWith('/push/abc'));
  T('b7_push_subs').update(stRow.id, { endpoint: push.base + '/push/gone' });
  await call(ptok, 'POST', '/api/v1/b7/push/test', {});
  ok(
    !T('b7_push_subs')
      .all()
      .some(s => s.endpoint.endsWith('/push/gone')),
    'B7-079 410 from the push service removes the subscription',
  );
  // B7-080 sms
  const sms = await fake((q, r) => {
    r.setHeader('content-type', 'application/json');
    r.end(JSON.stringify({ SMSMessageData: { Recipients: [{ status: 'Success', messageId: 'ATXid_1' }] } }));
  });
  process.env.LC_SMS_URL = sms.base + '/version1/messaging';
  process.env.LC_SMS_KEY = 'k-123';
  process.env.LC_SMS_USERNAME = 'sandbox';
  process.env.LC_SMS_SENDER = 'MEASUR';
  const s5 = ctx.auth.issue(T('users').get(ctx.identity.ensure('ST005').id));
  ok(
    (await call(s5, 'POST', '/api/v1/b7/sms/start', { phone: '0712345678' })).s === 400,
    'B7-080 local-format number refused',
  );
  ok(
    (await call(s5, 'POST', '/api/v1/b7/sms/start', { phone: '+254612345678' })).s === 400,
    'B7-080 non-mobile prefix refused',
  );
  const st = await call(s5, 'POST', '/api/v1/b7/sms/start', { phone: '+254712345678' });
  ok(st.s === 201 && st.j.sent === true && sms.hits.length === 1, 'B7-080 code sent through the provider');
  const form = new URLSearchParams(sms.hits[0].body.toString());
  ok(
    sms.hits[0].headers.apikey === 'k-123' &&
      form.get('username') === 'sandbox' &&
      form.get('to') === '+254712345678' &&
      form.get('from') === 'MEASUR' &&
      /\b\d{6}\b/.test(form.get('message')),
    'B7-080 provider request has apiKey header, username, to, from and message',
  );
  const code = /\b(\d{6})\b/.exec(form.get('message'))[1];
  ok(
    (await call(s5, 'POST', '/api/v1/b7/sms/confirm', { code: code === '000000' ? '111111' : '000000' }))
      .s === 400,
    'B7-080 wrong code refused',
  );
  ok(
    (await call(s5, 'POST', '/api/v1/b7/sms/confirm', { code })).j.verified === true,
    'B7-080 right code verifies',
  );
  const u5 = ctx.identity.ensure('ST005').id;
  const o1 = await ctx.b7.sendSms(u5, 'Hello one');
  ok(o1.sent === true && sms.hits.length === 2, 'B7-080 alert sent to the verified number');
  await ctx.b7.sendSms(u5, 'two');
  await ctx.b7.sendSms(u5, 'three');
  const o4 = await ctx.b7.sendSms(u5, 'four');
  ok(
    o4.sent === false && o4.reason === 'daily_cap',
    'B7-080 per-person daily cap of 3 holds (code SMS not counted as alert)',
  );
  ok(
    (await ctx.b7.sendSms(ctx.identity.ensure('ST006').id, 'x')).reason === 'no_verified_number',
    'B7-080 unverified person gets nothing',
  );
  T('b7_sms').update(
    T('b7_sms')
      .all()
      .find(x => x.userId === u5).id,
    { verified: false, codeHash: 'x', codeExp: Date.now() - 1000, tries: 0 },
  );
  ok(
    (await call(s5, 'POST', '/api/v1/b7/sms/confirm', { code: '123456' })).s === 410,
    'B7-080 expired code refused',
  );
  delete process.env.LC_SMS_KEY;
  ok(
    (await call(s5, 'POST', '/api/v1/b7/sms/start', { phone: '+254712345678' })).j.reason ===
      'not_configured',
    'B7-080 without credentials nothing is sent and the reply says so',
  );
  // B7-081 escalation ladder
  process.env.LC_SMS_KEY = 'k-123';
  T('b7_sms').update(
    T('b7_sms')
      .all()
      .find(x => x.userId === u5).id,
    { verified: true },
  );
  T('b7_sms_log')
    .all()
    .forEach(x => T('b7_sms_log').remove(x.id));
  T('b7_push_subs').insert({
    userId: u5,
    endpoint: push.base + '/push/ladder',
    p256dh: b64u(uaRaw),
    auth: b64u(auth),
  });
  const pushBefore = push.hits.length,
    smsBefore = sms.hits.length;
  const nn = T('notifications').insert({
    userId: u5,
    type: 'session.cancelled',
    sessionId: null,
    title: 'Class cancelled',
    body: 'Tomorrow 10:00 is cancelled',
    read: false,
    createdAt: Date.now() - 11 * 60000,
  });
  await run('notification-escalation-ladder');
  await sleep(400);
  ok(
    push.hits.length === pushBefore + 1 && sms.hits.length === smsBefore + 1,
    'B7-081 unread notice escalated to push and SMS (' +
      (push.hits.length - pushBefore) +
      ', ' +
      (sms.hits.length - smsBefore) +
      ')',
  );
  await run('notification-escalation-ladder');
  await sleep(300);
  ok(push.hits.length === pushBefore + 1 && sms.hits.length === smsBefore + 1, 'B7-081 each step taken once');
  const nn2 = T('notifications').insert({
    userId: u5,
    type: 'session.cancelled',
    title: 'Read one',
    body: 'x',
    read: true,
    createdAt: Date.now() - 20 * 60000,
  });
  const nn3 = T('notifications').insert({
    userId: u5,
    type: 'chat.mention',
    title: 'Not critical',
    body: 'x',
    read: false,
    createdAt: Date.now() - 20 * 60000,
  });
  await run('notification-escalation-ladder');
  await sleep(300);
  ok(push.hits.length === pushBefore + 1, 'B7-081 read or non-critical notices are not escalated');
  push.s.close();
  sms.s.close();
  delete process.env.LC_SMS_KEY;
  delete process.env.LC_SMS_URL;
  // B7-082 template approval
  const a2 = T('users').insert({ externalId: 'ADM002', name: 'Second Admin', role: 'admin', active: true });
  const a2tok = ctx.auth.issue(a2);
  const cur = T('kv').get('templates').v['session.reminder'];
  ok(
    (
      await A('POST', '/api/v1/b7/comms/template-proposals', {
        type: 'session.reminder',
        title: 'Hi {{password}}',
        body: 'xxxx',
      })
    ).s === 422,
    'B7-082 new placeholder refused',
  );
  ok(
    (
      await A('POST', '/api/v1/b7/comms/template-proposals', {
        type: 'no.such.type',
        title: 'abc',
        body: 'abc',
      })
    ).s === 404,
    'B7-082 unknown type refused',
  );
  const pr = await A('POST', '/api/v1/b7/comms/template-proposals', {
    type: 'session.reminder',
    title: '{{title}} starts in {{minutes}} min',
    body: 'Be ready: {{title}}',
  });
  ok(
    pr.s === 201 && pr.j.proposal.previewTitle === 'Database Systems starts in 10 min',
    'B7-082 preview rendered with sample values: ' + pr.j.proposal?.previewTitle,
  );
  ok(
    (await A('POST', '/api/v1/b7/comms/template-proposals/approve', { id: pr.j.proposal.id })).s === 403,
    'B7-082 the proposer cannot approve',
  );
  ok(
    T('kv').get('templates').v['session.reminder'].title === cur.title,
    'B7-082 live template unchanged before approval',
  );
  const ap = await call(a2tok, 'POST', '/api/v1/b7/comms/template-proposals/approve', {
    id: pr.j.proposal.id,
  });
  ok(
    ap.s === 200 &&
      T('kv').get('templates').v['session.reminder'].title === '{{title}} starts in {{minutes}} min' &&
      T('kv').get('templates').v['session.reminder'].v === (cur.v || 0) + 1,
    'B7-082 second administrator’s approval replaces the template and bumps the version',
  );
  ok(
    (await call(a2tok, 'POST', '/api/v1/b7/comms/template-proposals/approve', { id: pr.j.proposal.id })).s ===
      404,
    'B7-082 a proposal can be approved once',
  );
  // B7-083 unsubscribe
  process.env.LC_PUBLIC_URL = 'https://live.example.ac.ke';
  const sUser = ctx.identity.ensure('ST008');
  const url = ctx.b7.unsubscribeUrl(sUser.id);
  ok(
    url.startsWith('https://live.example.ac.ke/api/v1/b7/unsubscribe?t=' + sUser.id + '.'),
    'B7-083 link built from the public URL',
  );
  const tokq = url.split('?t=')[1];
  ok(
    (await call(null, 'POST', '/api/v1/b7/unsubscribe?t=' + sUser.id + '.deadbeef')).s === 400,
    'B7-083 bad signature refused',
  );
  ok(
    (await call(null, 'POST', '/api/v1/b7/unsubscribe?t=' + tokq)).j.unsubscribed === true &&
      T('notif_prefs').find(p => p.userId === sUser.id).email === false,
    'B7-083 one click turns e-mail off without signing in',
  );
  ctx.jobs.enqueue('email', { notificationId: 'n1', to: 'ST008', subject: 's', preview: 'body text' });
  const job = T('jobs')
    .all()
    .filter(j => j.name === 'email' || j.type === 'email')
    .pop();
  ok(
    job &&
      /Stop optional e-mails: https:\/\/live.example.ac.ke\/api\/v1\/b7\/unsubscribe\?t=/.test(
        JSON.stringify(job),
      ),
    'B7-083 e-mail jobs carry the link: ' + JSON.stringify(job).slice(0, 160),
  );
  delete process.env.LC_PUBLIC_URL;
  // B7-084 CSP collector
  const csp = (b, ct = 'application/csp-report') =>
    call(null, 'POST', '/api/v1/b7/csp-report', b, {
      rawBody: true,
      headers: { 'content-type': ct, 'x-forwarded-for': '9.9.9.9' },
    });
  const rep = {
    'csp-report': {
      'document-uri': 'https://live.example/app?token=abc',
      'blocked-uri': 'https://evil.example/x.js?q=1',
      'effective-directive': 'script-src-elem',
    },
  };
  await csp(JSON.stringify(rep));
  await csp(JSON.stringify(rep));
  await csp(
    JSON.stringify([
      {
        body: {
          documentURL: 'https://live.example/app',
          blockedURL: 'inline',
          effectiveDirective: 'style-src-attr',
        },
      },
    ]),
    'application/reports+json',
  );
  const cv = (await A('GET', '/api/v1/b7/security/csp')).j.rows;
  const e1 = cv.find(x => x.directive === 'script-src-elem');
  ok(
    e1 &&
      e1.count === 2 &&
      e1.blocked === 'https://evil.example/x.js' &&
      e1.doc === 'https://live.example/app',
    'B7-084 grouped by rule and address, query strings stripped: ' + JSON.stringify(e1),
  );
  ok(
    cv.some(x => x.directive === 'style-src-attr' && x.blocked === 'inline'),
    'B7-084 reports+json format accepted',
  );
  const hdr = await call(null, 'GET', '/');
  ok(
    /report-uri \/api\/v1\/b7\/csp-report/.test(hdr.h.get('content-security-policy') || ''),
    'B7-084 page policy names the report address: ' + (hdr.h.get('content-security-policy') || '').slice(-60),
  );
  for (let i = 0; i < 40; i++)
    await csp(
      JSON.stringify({
        'csp-report': {
          'blocked-uri': 'https://flood.example/' + i,
          'effective-directive': 'img-src',
          'document-uri': 'https://x/',
        },
      }),
    );
  ok(
    (await A('GET', '/api/v1/b7/security/csp')).j.rows.filter(x => x.directive === 'img-src').length <= 30,
    'B7-084 at most 30 reports per minute per address',
  );
  // B7-085 upload quota
  await A('PUT', '/api/v1/b7/ops/upload-quota', { trainerMb: 1 });
  const up = (n, name) =>
    call(tr.token, 'POST', `/api/v1/sessions/${live.session.id}/materials`, Buffer.alloc(n, 97), {
      rawBody: true,
      headers: { 'content-type': 'application/octet-stream', 'x-file-name': name },
    });
  const u1 = await up(700000, 'q1.txt');
  ok(u1.s === 201, 'B7-085 first upload within the allowance: ' + u1.s + JSON.stringify(u1.j).slice(0, 100));
  const u2 = await up(700000, 'q2.txt');
  ok(
    u2.s === 413 && u2.j.error === 'upload_quota_exceeded' && u2.j.remainingBytes < 700000,
    'B7-085 second upload would pass the limit: ' + u2.s,
  );
  const qr = (await A('GET', '/api/v1/b7/ops/upload-quota')).j.rows[0];
  ok(qr.mb >= 0.66 && qr.limitMb === 1, 'B7-085 usage listed for admins: ' + JSON.stringify(qr));
  await A('PUT', '/api/v1/b7/ops/upload-quota', { trainerMb: 600 });
  // B7-086 chat strikes
  const cs = drillLiveLocal(ctx);
  const stuTok = ctx.auth.issue(cs.students[0]);
  const mod = n => {
    for (let i = 0; i < n; i++)
      T('moderation').insert({
        sessionId: cs.session.id,
        targetUser: cs.students[0].id,
        action: 'delete_message',
        ts: Date.now(),
      });
  };
  mod(2);
  const chat = () => call(stuTok, 'POST', `/api/v1/sessions/${cs.session.id}/chat`, { text: 'hello' });
  ok((await chat()).s === 200 || (await chat()).s === 201, 'B7-086 two strikes: chat still open');
  mod(1);
  const blocked = await chat();
  ok(
    blocked.s === 403 &&
      blocked.j.error === 'chat_timeout' &&
      blocked.j.minutesLeft >= 4 &&
      blocked.j.minutesLeft <= 5,
    'B7-086 third strike mutes chat for 5 minutes: ' + JSON.stringify(blocked.j),
  );
  ok(
    T('notifications')
      .all()
      .some(n => n.type === 'chat.timeout' && n.userId === cs.students[0].id),
    'B7-086 student told',
  );
  const leadTok = ctx.auth.issue(cs.lead);
  ok(
    (await call(leadTok, 'GET', `/api/v1/sessions/${cs.session.id}/b7/chat-timeouts`)).j.rows.length === 1,
    'B7-086 staff list shows the timeout',
  );
  ok(
    (
      await call(stuTok, 'POST', `/api/v1/sessions/${cs.session.id}/b7/chat-timeouts/lift`, {
        userId: cs.students[0].id,
      })
    ).s === 403,
    'B7-086 student cannot lift',
  );
  ok(
    (
      await call(leadTok, 'POST', `/api/v1/sessions/${cs.session.id}/b7/chat-timeouts/lift`, {
        userId: cs.students[0].id,
      })
    ).j.lifted === true && (await chat()).s < 300,
    'B7-086 staff lift reopens chat',
  );
  mod(1);
  const b2 = await chat();
  ok(
    b2.s === 403 && b2.j.minutesLeft >= 9 && b2.j.minutesLeft <= 10,
    'B7-086 the next timeout is twice as long (10 min): ' + JSON.stringify(b2.j),
  );
  const other = ctx.auth.issue(cs.students[1]);
  ok(
    (await call(other, 'POST', `/api/v1/sessions/${cs.session.id}/chat`, { text: 'hi' })).s < 300,
    'B7-086 other students unaffected',
  );
  cs.end();
  // B7-087 token binding
  const adm2 = await t.login('ADM001');
  const bind = ua =>
    call(adm2.token, 'GET', '/api/v1/b7/security/token-binding', undefined, {
      headers: { 'user-agent': ua, 'accept-language': 'en' },
    });
  ok(
    (await bind('Browser/1')).s === 200 && (await bind('Browser/1')).s === 200,
    'B7-087 same browser keeps working',
  );
  const bm = await bind('Other/9');
  ok(bm.s === 401 && bm.j.error === 'token_binding_mismatch', 'B7-087 different browser refused: ' + bm.s);
  ok(
    T('b3_alerts')
      .all()
      .some(a => a.kind === 'security.token_binding' && a.severity === 'critical'),
    'B7-087 critical alert raised',
  );
  const stA = await call(st1.token, 'GET', '/api/v1/b7/me/since-last-visit', undefined, {
      headers: { 'user-agent': 'A/1' },
    }),
    stB = await call(st1.token, 'GET', '/api/v1/b7/me/since-last-visit', undefined, {
      headers: { 'user-agent': 'B/2' },
    });
  ok(stA.s === 200 && stB.s === 200, 'B7-087 students are not bound');
  // B7-088 trusted proxies
  const { resolveIp, inCidr } = await import(
    '../../src/services/b7/121-sec/b7-088-trusted-proxy-resolver.js'
  );
  ok(
    inCidr('10.1.2.3', '10.0.0.0/8') &&
      !inCidr('11.1.2.3', '10.0.0.0/8') &&
      inCidr('::ffff:127.0.0.1', '127.0.0.1') &&
      inCidr('192.168.1.77', '192.168.1.64/26') &&
      !inCidr('192.168.1.130', '192.168.1.64/26'),
    'B7-088 CIDR matching',
  );
  ok(
    resolveIp('10.0.0.1', '203.0.113.9, 10.0.0.5', ['10.0.0.0/8']) === '203.0.113.9' &&
      resolveIp('8.8.8.8', '203.0.113.9', ['10.0.0.0/8']) === '8.8.8.8' &&
      resolveIp('10.0.0.1', '1.1.1.1, 2.2.2.2, 10.0.0.5', ['10.0.0.0/8']) === '2.2.2.2',
    'B7-088 right-most untrusted hop; untrusted peers cannot forge',
  );
  process.env.LC_TRUSTED_PROXIES = '127.0.0.1';
  const via = await A('GET', '/api/v1/b7/security/trusted-proxies', undefined, {
    headers: { 'x-forwarded-for': '203.0.113.9' },
  });
  ok(
    via.j.yourAddressAsSeen === '203.0.113.9' && /127\.0\.0\.1/.test(via.j.peer),
    'B7-088 live request address replaced: ' + JSON.stringify(via.j),
  );
  process.env.LC_TRUSTED_PROXIES = '10.0.0.0/8';
  const via2 = await A('GET', '/api/v1/b7/security/trusted-proxies', undefined, {
    headers: { 'x-forwarded-for': '203.0.113.9' },
  });
  ok(via2.j.yourAddressAsSeen !== '203.0.113.9', 'B7-088 header ignored when the peer is not a listed proxy');
  delete process.env.LC_TRUSTED_PROXIES;
}
function drillLiveLocal(ctx) {
  const lead = ctx.identity.ensure('TR001'),
    co = ctx.portal.cohort('C2026-ICT');
  const cls = ctx.db.t('classes').insert({
    title: 'strike test',
    cohortId: 'C2026-ICT',
    courseId: co.course,
    unitId: co.unit,
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: lead.id,
    coIds: [],
    assessorIds: [],
    policy: ctx.classes.sanitizePolicy({}),
    createdBy: lead.id,
  });
  const now = Date.now();
  const s = ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 1,
    plannedStart: now - 300000,
    plannedEnd: now + 3000000,
    actualStart: now - 300000,
    actualEnd: null,
    status: 'live',
    substituteLeadId: null,
  });
  const mem = (u, role) =>
    ctx.db.t('memberships').insert({
      sessionId: s.id,
      userId: u.id,
      role,
      state: 'active',
      displayName: u.name,
      admittedAt: now,
      joinedAt: now,
    });
  mem(lead, 'lead');
  const students = ['ST021', 'ST022'].map(e => ctx.identity.ensure(e));
  students.forEach(u => mem(u, 'student'));
  return {
    session: s,
    lead,
    students,
    end: () => {
      ctx.sm.transition(s, 'cancelled', { force: true, actor: 'test' });
    },
  };
}
