// B12-013 (LC-356): SMS and WhatsApp channels against stand-in provider servers.
import http from 'node:http';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1, tr } = W;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const hits = { sms: [], wa: [] };
  let failSms = false;
  const srv = http.createServer((req, res) => {
    let b = '';
    req.on('data', d => (b += d));
    req.on('end', () => {
      if (req.url === '/version1/messaging') {
        const p = Object.fromEntries(new URLSearchParams(b));
        hits.sms.push({ key: req.headers.apikey, ...p });
        if (failSms) {
          res.writeHead(500);
          return res.end('{}');
        }
        res.writeHead(201, { 'content-type': 'application/json' });
        return res.end(
          JSON.stringify({
            SMSMessageData: {
              Recipients: [{ statusCode: 101, status: 'Success', messageId: 'AT-' + hits.sms.length }],
            },
          }),
        );
      }
      if (/\/PN1\/messages$/.test(req.url)) {
        hits.wa.push({ auth: req.headers.authorization, body: JSON.parse(b) });
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ messages: [{ id: 'wamid.' + hits.wa.length }] }));
      }
      res.writeHead(404);
      res.end();
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + srv.address().port;
  const me = ctx.identity.ensure('ST001');
  const code = ch => {
    const m =
      ch === 'wa'
        ? hits.wa.at(-1)?.body?.template?.components?.[0]?.parameters?.[0]?.text
        : hits.sms.at(-1)?.message;
    return /code: (\d{6})/.exec(m || '')?.[1];
  };
  try {
    let r = await call(st1.token, 'PUT', '/api/v1/b12/channels/me', { phone: '+254712345678', sms: true });
    ok(
      r.s === 200 && r.j.result.pending[0].state === 'not_approved_by_institution' && hits.sms.length === 0,
      'B12-013 nothing is sent while the institution has not approved SMS',
    );
    ok(
      (await call(st1.token, 'PUT', '/api/v1/b12/channels/config', { channel: 'sms', approved: true })).s ===
        403,
      'B12-013 students cannot approve channels',
    );
    ok(
      (await call(adm.token, 'PUT', '/api/v1/b12/channels/config', { channel: 'sms', approved: true })).s ===
        400,
      'B12-013 approving without provider settings is refused',
    );
    r = await call(adm.token, 'PUT', '/api/v1/b12/channels/config', {
      channel: 'sms',
      approved: true,
      baseUrl: base,
      username: 'measur',
      apiKey: 'sekret-key-123',
      sender: 'MEASUR',
    });
    ok(r.s === 200 && r.j.result.ready, 'B12-013 an administrator approves SMS with provider settings');
    const cg = await call(adm.token, 'GET', '/api/v1/b12/channels/config');
    ok(
      !JSON.stringify(cg.j).includes('sekret-key-123') && cg.j.result.sms.apiKey.startsWith('••••'),
      'B12-013 the provider secret is never shown again',
    );
    ok(
      (await call(st1.token, 'PUT', '/api/v1/b12/channels/me', { phone: '0712345678' })).s === 400,
      'B12-013 phone numbers must be in international format',
    );
    r = await call(st1.token, 'PUT', '/api/v1/b12/channels/me', { phone: '+254712345678', sms: true });
    ok(
      r.j.result.pending[0].state === 'code_sent' &&
        hits.sms.length === 1 &&
        hits.sms[0].to === '+254712345678' &&
        hits.sms[0].key === 'sekret-key-123' &&
        hits.sms[0].from === 'MEASUR',
      'B12-013 a verification code is sent by SMS through the provider API',
    );
    // before verification: notifications do not use SMS
    ctx.notify([me.id], { type: 'session.scheduled', vars: { title: 'Before verify' } });
    await ctx.jobsTick();
    ok(hits.sms.length === 1, 'B12-013 an unverified number receives no class messages');
    ok(
      (await call(st1.token, 'POST', '/api/v1/b12/channels/me/verify', { channel: 'sms', code: '000000' }))
        .s === 400,
      'B12-013 a wrong code is refused',
    );
    const c1 = code('sms');
    r = await call(st1.token, 'POST', '/api/v1/b12/channels/me/verify', { channel: 'sms', code: c1 });
    ok(r.s === 200 && r.j.result.verified.sms > 0, 'B12-013 the right code verifies the number');
    for (let i = 0; i < 5; i++)
      await call(tr.token, 'POST', '/api/v1/b12/channels/me/verify', { channel: 'sms', code: '111111' }); // no pending code for the trainer
    // notifications now also go out by SMS and the status is recorded
    const ids = ctx.notify([me.id], { type: 'session.scheduled', vars: { title: 'Algebra 101' } });
    await ctx.jobsTick();
    ok(
      hits.sms.length === 2 && /Algebra 101/.test(hits.sms[1].message),
      'B12-013 a class notification arrives as an SMS',
    );
    ok(
      ctx.db.t('notifications').get(ids[0]).channels.sms === 'delivered',
      'B12-013 the SMS status is written on the notification',
    );
    ctx.notify([me.id], {
      type: 'attendance.dispute.decision',
      title: 'Secret title',
      body: 'Disputed grade details',
    });
    await ctx.jobsTick();
    ok(
      hits.sms.length === 3 && !/Secret|grade/.test(hits.sms[2].message),
      'B12-013 sensitive notification types send no details by SMS',
    );
    // provider failure: status retrying, then success on retry
    failSms = true;
    const id4 = ctx.notify([me.id], { type: 'session.scheduled', vars: { title: 'Flaky' } });
    await ctx.jobsTick();
    ok(
      ctx.db.t('notifications').get(id4[0]).channels.sms === 'retrying' &&
        ctx.db.t('jobs').find(j => j.name === 'channel' && j.status === 'queued' && j.attempts === 1),
      'B12-013 a provider failure leaves the job queued for retry and the status “retrying”',
    );
    failSms = false;
    ctx.db
      .t('jobs')
      .where(j => j.name === 'channel' && j.status === 'queued')
      .forEach(j => ctx.db.t('jobs').update(j.id, { runAt: 0 }));
    await ctx.jobsTick();
    ok(ctx.db.t('notifications').get(id4[0]).channels.sms === 'delivered', 'B12-013 the retry delivers it');
    // daily cap
    let capped = 0;
    for (let i = 0; i < 12; i++) {
      const id = ctx.notify([me.id], { type: 'session.scheduled', vars: { title: 'Cap ' + i } })[0];
      await ctx.jobsTick();
      if (ctx.db.t('notifications').get(id).channels.sms === 'capped') capped++;
    }
    ok(
      capped > 0 &&
        ctx.db
          .t('b12_channel_log')
          .count(x => x.userId === me.id && x.status === 'sent' && x.kind !== 'otp') <= 10,
      'B12-013 no more than 10 messages a day per person',
    );
    // whatsapp
    r = await call(adm.token, 'PUT', '/api/v1/b12/channels/config', {
      channel: 'whatsapp',
      approved: true,
      baseUrl: base,
      phoneNumberId: 'PN1',
      accessToken: 'wa-token-xyz',
      templateName: 'class_update',
    });
    ok(r.s === 200, 'B12-013 WhatsApp is approved with its settings');
    await call(st1.token, 'PUT', '/api/v1/b12/channels/me', { whatsapp: true });
    ok(
      hits.wa.length === 1 &&
        hits.wa[0].auth === 'Bearer wa-token-xyz' &&
        hits.wa[0].body.type === 'template' &&
        hits.wa[0].body.to === '254712345678',
      'B12-013 a WhatsApp verification code goes out as a template message to the number without “+”',
    );
    await call(st1.token, 'POST', '/api/v1/b12/channels/me/verify', {
      channel: 'whatsapp',
      code: code('wa'),
    });
    const nw = hits.wa.length;
    ctx.db
      .t('b12_channel_log')
      .where(x => x.userId === me.id)
      .forEach(x => ctx.db.t('b12_channel_log').remove(x.id));
    ctx.notify([me.id], { type: 'session.started', vars: { title: 'Live now' } });
    await ctx.jobsTick();
    ok(
      hits.wa.length === nw + 1 &&
        /Live now/.test(hits.wa.at(-1).body.template.components[0].parameters[0].text),
      'B12-013 class notifications also arrive on WhatsApp',
    );
    // removal
    r = await call(st1.token, 'DELETE', '/api/v1/b12/channels/me');
    const n0 = hits.sms.length;
    ctx.notify([me.id], { type: 'session.scheduled', vars: { title: 'After removal' } });
    await ctx.jobsTick();
    ok(r.j.result.phone === null && hits.sms.length === n0, 'B12-013 removing the number stops all messages');
    ok(
      ctx.db
        .t('b12_channel_contacts')
        .all()
        .every(c => !/^\+/.test(JSON.stringify(c.otp || {}))) &&
        !JSON.stringify(ctx.db.t('b12_channel_contacts').all()).includes(c1),
      'B12-013 only a hash of the code is stored',
    );
  } finally {
    srv.close();
  }
}
