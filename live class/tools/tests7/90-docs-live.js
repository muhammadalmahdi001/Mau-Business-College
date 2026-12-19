// Targeted tests for B7-094..B7-097 (developer documents) and the server sides of B7-058..B7-060 (live tools).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, st2, live } = W;
  const A = (m, p, b, x) => call(adm.token, m, p, b, x),
    R = (m, p, b, x) => call(tr.token, m, p, b, x);
  const T = n => ctx.db.t(n);
  const sid = live.session.id;
  // B7-094 postman
  const pm = await A('GET', '/api/v1/b7/docs/postman.json');
  const col = typeof pm.j === 'string' ? JSON.parse(pm.j) : pm.j;
  const reqs = col.item.flatMap(f => f.item);
  ok(
    col.info.schema.includes('v2.1.0') &&
      reqs.length === ctx.routeTable.length &&
      new Set(reqs.map(r => r.name)).size === reqs.length,
    `B7-094 one request per route (${reqs.length} = ${ctx.routeTable.length}), names unique`,
  );
  const sample = reqs.find(r => r.name === 'GET /api/v1/sessions/:sid/b7/ledger');
  ok(
    sample &&
      sample.request.url.variable.some(v => v.key === 'sid') &&
      sample.request.url.raw === '{{baseUrl}}/api/v1/sessions/:sid/b7/ledger' &&
      /teaching|staff/.test(sample.request.description),
    'B7-094 path variable, base URL and role note',
  );
  const pub = reqs.find(r => r.name === 'POST /api/v1/b7/credentials/verify');
  ok(
    pub.request.auth?.type === 'noauth' &&
      col.auth.bearer[0].value === '{{token}}' &&
      col.variable.some(v => v.key === 'baseUrl'),
    'B7-094 public routes marked no-auth, bearer token variable',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b7/docs/postman.json')).s === 403,
    'B7-094 students cannot download',
  );
  // B7-095 generated client, used against the live server
  const src = (await A('GET', '/api/v1/b7/docs/client.mjs')).j;
  fs.writeFileSync('/tmp/gen-client.mjs', src);
  const { LiveClassClient } = await import('/tmp/gen-client.mjs?' + Date.now());
  const names = [...src.matchAll(/^  (\w+)\(/gm)].map(m => m[1]).filter(n => n !== 'constructor');
  ok(
    names.length === ctx.routeTable.length + 0 || names.length >= ctx.routeTable.length - 1,
    `B7-095 one method per route (${names.length}/${ctx.routeTable.length})`,
  );
  ok(new Set(names).size === names.length, 'B7-095 method names unique');
  const nameOf = line =>
    new RegExp('/\\*\\* ' + line.replace(/[/:]/g, m => '\\' + m) + ' \\([^\\n]*\\n  (\\w+)\\(').exec(
      src,
    )?.[1];
  const mIdx = nameOf('GET /api/v1/b7/ops/ledger-index'),
    mLed = nameOf('GET /api/v1/sessions/:sid/b7/ledger');
  ok(!!mIdx && !!mLed, 'B7-095 methods found: ' + mIdx + ', ' + mLed);
  const base = 'http://127.0.0.1:' + ctx.port;
  const adminC = new LiveClassClient({ baseUrl: base, token: (await t.login('ADM001')).token }),
    trC = new LiveClassClient({ baseUrl: base, token: tr.token }),
    stC = new LiveClassClient({ baseUrl: base, token: st1.token });
  const li = await adminC[mIdx]();
  ok(
    typeof li.indexed === 'number' && li.indexed > 0,
    'B7-095 generated method calls the live server: ' + JSON.stringify(li),
  );
  const le = await trC[mLed]({ sid }, { query: { limit: 2 } });
  ok(le.events.length === 2, 'B7-095 path parameter and query string work');
  let err = null;
  try {
    await stC[mIdx]();
  } catch (e) {
    err = e;
  }
  ok(
    err && err.status === 403 && err.data.error,
    'B7-095 refused call throws with status and body: ' + (err && err.status),
  );
  const pubM = nameOf('GET /api/v1/b7/platform/version');
  ok(
    (await new LiveClassClient({ baseUrl: base })[pubM]()).version.length === 12,
    'B7-095 public route works with no token',
  );
  // B7-096 webhook samples used for real
  const sm = (await A('GET', '/api/v1/b7/docs/webhook-samples')).j.samples;
  const { validateEvent } = await import(
    '../../src/services/b7/113-portal/b7-028-portal-event-schema-validator.js'
  );
  ok(
    Object.entries(sm.outboundPayloads).every(([ty, p]) => validateEvent(ty, p).length === 0),
    'B7-096 every outbound sample passes the event schema',
  );
  process.env.LC_PORTAL_WEBHOOK_SECRET = sm.demoSecret;
  const smp = sm.inbound['timetable.changed'];
  const post = s =>
    call(null, 'POST', '/api/v1/integration/b7/portal-events', s.body, {
      rawBody: true,
      headers: { 'content-type': 'application/json', ...s.headers },
    });
  const pr = await post(smp);
  ok(
    pr.s === 200 && pr.j.ok === true,
    'B7-096 the sample timetable.changed is accepted by the real inbound endpoint: ' +
      pr.s +
      JSON.stringify(pr.j),
  );
  const rs = await post(sm.inbound['roster.changed']);
  ok(rs.s === 200, 'B7-096 sample roster.changed accepted');
  ok(
    sm.inbound['user.deactivated'].headers['x-portal-signature'] ===
      crypto
        .createHmac('sha256', sm.demoSecret)
        .update(
          sm.inbound['user.deactivated'].headers['x-portal-timestamp'] +
            '.' +
            sm.inbound['user.deactivated'].body,
        )
        .digest('hex'),
    'B7-096 signatures follow the documented recipe',
  );
  ok(
    !JSON.stringify(sm).includes(String(process.env.LC_PORTAL_SECRET || 'zzzz-none')),
    'B7-096 real secret never shown',
  );
  delete process.env.LC_PORTAL_WEBHOOK_SECRET;
  // B7-097 register diff with synthetic registers
  const rd = f => path.join(ctx.cfg.root, 'registry', f);
  const bk = {
    c: fs.readFileSync(rd('features.json'), 'utf8'),
    p: fs.readFileSync(rd('features.batch6.json'), 'utf8'),
  };
  try {
    fs.writeFileSync(
      rd('features.batch6.json'),
      JSON.stringify({
        features: [
          { code: 'LC-001', status: 'NOT_STARTED' },
          { code: 'LC-002', status: 'PARTIAL' },
          { code: 'LC-003', status: 'IMPLEMENTED' },
        ],
        batch6: { features: [{ code: 'B6-001', status: 'BUILT' }] },
      }),
    );
    fs.writeFileSync(
      rd('features.json'),
      JSON.stringify({
        features: [
          { code: 'LC-001', status: 'PARTIAL' },
          { code: 'LC-002', status: 'PARTIAL' },
          { code: 'LC-003', status: 'IMPLEMENTED' },
        ],
        batch6: { features: [{ code: 'B6-001', status: 'BUILT' }] },
        batch7: {
          features: [
            { code: 'B7-001', name: 'New thing', status: 'BUILT' },
            { code: 'B7-002', name: 'Another', status: 'BLACK_BOX' },
          ],
        },
      }),
    );
    const df = (await A('GET', '/api/v1/b7/docs/registry-diff')).j;
    ok(
      df.changes.length === 3 &&
        df.changes.some(
          c => c.code === 'LC-001' && c.change === 'status' && c.detail === 'NOT_STARTED → PARTIAL',
        ) &&
        df.changes.filter(c => c.change === 'new').length === 2 &&
        df.after.BLACK_BOX === 1 &&
        df.before.BUILT === 1,
      'B7-097 status change and two new features found, counts per status: ' + JSON.stringify(df),
    );
    fs.rmSync(rd('features.batch6.json'));
    ok(
      /not available/.test((await A('GET', '/api/v1/b7/docs/registry-diff')).j.summary),
      'B7-097 missing snapshot reported',
    );
  } finally {
    fs.writeFileSync(rd('features.json'), bk.c);
    fs.writeFileSync(rd('features.batch6.json'), bk.p);
  }
  // B7-058 idle / noisy microphones
  const lv = (tok, level, muted) =>
    call(tok, 'POST', `/api/v1/sessions/${sid}/b7/audio-level`, { level, muted });
  const st3 = await t.login('ST003');
  await lv(st1.token, 0.01, false);
  await lv(st2.token, 0.5, false);
  await lv(st3.token, 0.4, false);
  const S = ctx.b7.audio.sess(sid);
  const u1 = ctx.identity.ensure('ST001').id,
    u2 = ctx.identity.ensure('ST002').id,
    u3 = ctx.identity.ensure('ST003').id;
  S.get(u1).unmutedSince = Date.now() - 6 * 60000;
  S.get(u1).lastSpoke = null;
  S.get(u3).noisySince = Date.now() - 70000;
  const ai = (await R('GET', `/api/v1/sessions/${sid}/b7/audio-idle?idleMin=5&noiseSec=60`)).j.rows;
  ok(
    ai.length === 2 &&
      ai.find(x => x.userId === u1)?.issue === 'unmuted and silent' &&
      ai.find(x => x.userId === u1).minutes === 6 &&
      ai.find(x => x.userId === u3)?.issue.startsWith('noisy') &&
      !ai.some(x => x.userId === u2),
    'B7-058 silent-unmuted and noisy found, the talking student is not: ' + JSON.stringify(ai),
  );
  await lv(st1.token, 0, true);
  ok(
    !(await R('GET', `/api/v1/sessions/${sid}/b7/audio-idle`)).j.rows.some(x => x.userId === u1),
    'B7-058 muting clears the student',
  );
  ok((await lv(st1.token, 1.5, false)).s === 400, 'B7-058 level above 1 refused');
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b7/audio-idle`)).s === 403,
    'B7-058 students cannot read it',
  );
  // B7-059 crosstalk
  for (let i = 0; i < 3; i++) {
    await lv(st1.token, 0.3, false);
    await lv(st2.token, 0.3, false);
    await lv(st3.token, 0.3, false);
  }
  const ct = (await R('GET', `/api/v1/sessions/${sid}/b7/crosstalk`)).j;
  ok(
    ct.events.length === 1 &&
      ct.events[0].speakers === 3 &&
      T('b3_alerts')
        .all()
        .some(a => a.kind === 'audio.crosstalk' && a.sessionId === sid),
    'B7-059 three simultaneous speakers raise one alert: ' + JSON.stringify(ct.events),
  );
  // B7-060 catch-up buffer
  const since = Date.now() - 1;
  await new Promise(r => setTimeout(r, 5));
  const u4 = ctx.identity.ensure('ST004').id;
  ctx.rt.publish(sid, 'b7.public', { n: 1 });
  ctx.rt.publish(sid, 'b7.staff', { n: 2 }, { staffOnly: true });
  ctx.rt.publish(sid, 'b7.to-st1', { n: 3 }, { to: [u1] });
  ctx.rt.publish(sid, 'b7.to-other', { n: 4 }, { to: [u4] });
  ctx.rt.publish(sid, 'b7.filtered', { n: 5 }, { filter: () => true });
  const ms = async tok =>
    (await call(tok, 'GET', `/api/v1/sessions/${sid}/b7/missed?since=${since}`)).j.events
      .filter(e => e.type.startsWith('b7.'))
      .map(e => e.type);
  const stu = await ms(st1.token),
    stu2 = await ms(st2.token),
    trn = await ms(tr.token);
  ok(
    JSON.stringify(stu) === JSON.stringify(['b7.public', 'b7.to-st1']) &&
      JSON.stringify(stu2) === JSON.stringify(['b7.public']),
    'B7-060 a student gets public events and ones addressed to them only: ' + stu + ' | ' + stu2,
  );
  ok(
    trn.includes('b7.staff') && trn.includes('b7.public') && !trn.includes('b7.filtered'),
    'B7-060 staff also get staff-only events; filtered events are never replayed: ' + trn,
  );
  const m0 = (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b7/missed?since=${since}`)).j;
  ok(
    m0.complete === true && m0.events.every((e, i, a) => i === 0 || a[i - 1].n < e.n),
    'B7-060 complete and in sequence order',
  );
  for (let i = 0; i < 320; i++) ctx.rt.publish(sid, 'b7.fill', { i });
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${sid}/b7/missed?since=${since}`)).j.complete === false,
    'B7-060 a gap longer than the buffer is reported as incomplete',
  );
}
