// B12-001/002 (LC-382): tenants and cross-tenant isolation, including a sweep of every route that takes a session id.
import { makeLive } from '../lib/seed.js';
import { tokenFor } from '../../src/lib/b11.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm } = W;
  const T = ctx.tenants;
  ok(
    T.all().length === 1 &&
      T.of(ctx.identity.ensure('ST001')) === 'default' &&
      T.isPlatform(ctx.db.t('users').find(u => u.role === 'admin')),
    'B12-001 a fresh installation has one tenant, "default"; everyone is in it and the admin is a platform admin',
  );
  // before a second tenant exists nothing changes: students still see their class
  const live = makeLive(ctx, ['ST001'], {});
  const sid = live.session.id;
  const st1 = tokenFor(ctx, 'ST001');
  const before = await call(st1, 'GET', '/api/v1/dashboard/upcoming');
  ok(
    before.s === 200 && before.j.sessions.some(s => s.id === sid),
    'B12-002 with a single tenant the guard changes nothing',
  );
  let r = await call(adm.token, 'POST', '/api/v1/b12/tenants', {
    id: 'acme',
    name: 'Acme Training College',
    prefixes: 'ACME-',
  });
  ok(r.s === 201 && r.j.tenant.id === 'acme', 'B12-001 a platform admin creates a tenant with an id prefix');
  ok(
    (await call(adm.token, 'POST', '/api/v1/b12/tenants', { id: 'acme', name: 'Again' })).s === 409 &&
      (
        await call(adm.token, 'POST', '/api/v1/b12/tenants', {
          id: 'other',
          name: 'Other',
          prefixes: 'ACME-',
        })
      ).s === 409 &&
      (await call(adm.token, 'POST', '/api/v1/b12/tenants', { id: 'Bad Id!', name: 'x' })).s === 400,
    'B12-001 duplicate id, duplicate prefix and malformed id are refused',
  );
  // people of the new tenant (their tenant comes from the external-id prefix)
  const clone = (ext, from) => {
    const b = { ...ctx.identity.ensure(from) };
    delete b.id;
    delete b.createdAt;
    delete b.updatedAt;
    return ctx.db.t('users').insert({ ...b, externalId: ext, name: ext });
  };
  const aAdm = clone('ACME-ADM1', 'ADM001'),
    aTr = clone('ACME-TR1', 'TR001'),
    aSt = clone('ACME-ST1', 'ST001');
  ok(
    T.of(aSt) === 'acme' &&
      T.of(aTr) === 'acme' &&
      !T.isPlatform(aAdm) &&
      T.isPlatform(ctx.identity.ensure('ADM001')),
    'B12-001 prefix puts new people in the tenant; its admin is not a platform admin',
  );
  const tkA = {
    adm: tokenFor(ctx, 'ACME-ADM1'),
    tr: tokenFor(ctx, 'ACME-TR1'),
    st: tokenFor(ctx, 'ACME-ST1'),
  };
  ok(
    T.ofSession(live.session) === 'default',
    'B12-001 the live class (lead TR001) belongs to the default tenant',
  );
  // layer 1: authorisation
  const dash = await call(tkA.st, 'GET', '/api/v1/dashboard/upcoming');
  ok(
    dash.s === 200 && !dash.j.sessions.some(s => s.id === sid),
    'B12-002 the other tenant’s dashboard does not list the default tenant’s class',
  );
  const one = await call(tkA.st, 'GET', `/api/v1/sessions/${sid}`);
  ok([403, 404].includes(one.s), 'B12-002 opening another tenant’s session by id is refused (' + one.s + ')');
  ok(
    (await call(tkA.adm, 'GET', `/api/v1/sessions/${sid}`)).s >= 400,
    'B12-002 an administrator of another tenant cannot open it either',
  );
  ok(
    (await call(adm.token, 'GET', `/api/v1/sessions/${sid}`)).s === 200 &&
      (await call(st1, 'GET', `/api/v1/sessions/${sid}`)).s === 200,
    'B12-002 the platform admin and the class’s own students still can',
  );
  // sweep: every route with :sid, tried by an acme student, trainer and admin
  const routes = ctx.routeTable.filter(x => x.p.includes(':sid') && !x.opts.public);
  const bad = [];
  let tried = 0;
  for (const rt of routes)
    for (const who of ['st', 'tr', 'adm']) {
      const p = rt.p.replace(/:sid/g, sid).replace(/:[a-zA-Z]+/g, 'x1');
      const x = await call(tkA[who], rt.method, p, rt.method === 'GET' ? undefined : {});
      tried++;
      if (x.s < 300 || x.s >= 500) bad.push(`${who} ${rt.method} ${rt.p} → ${x.s}`);
    }
  ok(
    tried >= 1000 && bad.length === 0,
    `B12-002 sweep: ${routes.length} session routes × 3 outside roles = ${tried} calls, none succeeded or crashed${bad.length ? ': ' + bad.slice(0, 5).join(' | ') : ''}`,
  );
  // layer 2: class / user / recording params
  const cid = live.cls.id;
  const o1 = await call(tkA.adm, 'POST', `/api/v1/classes/${cid}/timetable-link`, { ref: 'x' });
  ok(
    o1.s === 404,
    'B12-002 a class id of another tenant in the URL answers 404 even for a tenant admin (' + o1.s + ')',
  );
  // layer 3: tenant admin and platform routes
  const pa = await call(tkA.adm, 'GET', '/api/v1/b11/roles/matrix');
  ok(
    pa.s === 403 && pa.j.error === 'platform_admin_only',
    'B12-002 a tenant admin cannot use a platform-wide admin page (' + pa.s + ')',
  );
  ok(
    (await call(tkA.adm, 'GET', '/api/v1/b12/tenants')).s === 403 &&
      (await call(tkA.adm, 'POST', '/api/v1/b12/tenants', { id: 'zz', name: 'zz' })).s === 403,
    'B12-001 tenant admins cannot list or create tenants',
  );
  const me = await call(tkA.adm, 'GET', '/api/v1/b12/tenant/me');
  ok(
    me.j.tenant.id === 'acme' && !me.j.platformAdmin && me.j.counts.users >= 3,
    'B12-001 a tenant admin sees a summary of their own tenant',
  );
  // class creation inside the tenant, and cross-assignment
  const mk = await call(tkA.tr, 'POST', '/api/v1/classes', {
    title: 'Acme intro class',
    cohortId: 'C2026-ICT',
    startAt: Date.now() + 3600000,
    endAt: Date.now() + 7200000,
  });
  const created = mk.j?.class;
  if (mk.s === 201)
    ok(
      T.ofClass(ctx.db.t('classes').get(created.id)) === 'acme',
      'B12-001 a class created by a tenant trainer belongs to that tenant',
    );
  else
    ok(
      mk.s === 403 || mk.s === 400,
      'B12-001 class creation by a tenant trainer is gated by the portal assignment (' +
        mk.s +
        '), tenant stamping covered below',
    );
  const cA = ctx.db.t('classes').insert({
    title: 'Acme class',
    description: '',
    cohortId: 'C2026-ICT',
    courseId: live.cls.courseId,
    unitId: live.cls.unitId,
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: aTr.id,
    coIds: [],
    assessorIds: [],
    roomId: null,
    policy: live.cls.policy,
    timetableRef: null,
    createdBy: aTr.id,
  });
  ok(
    T.ofClass(cA) === 'acme',
    'B12-001 a class belongs to its lead trainer’s tenant when it has no explicit tenant',
  );
  const ca = await call(tkA.adm, 'POST', '/api/v1/classes', {
    title: 'Cross',
    cohortId: 'C2026-ICT',
    leadId: ctx.identity.ensure('TR001').id,
    startAt: Date.now() + 3600000,
    endAt: Date.now() + 7200000,
  });
  ok(
    ca.s === 400 && ca.j.error === 'cross_tenant_assignment',
    'B12-002 a tenant admin cannot make another tenant’s trainer the lead',
  );
  // layer 4: scrubbing of lists
  const before2 = ctx.tenantGuardStats.rowsRemoved;
  ctx.route && 0;
  const adminList = await call(tkA.adm, 'GET', '/api/v1/classes');
  ok(adminList.s < 500, 'B12-002 class list answers for a tenant admin (' + adminList.s + ')');
  const text = JSON.stringify(adminList.j || {});
  ok(
    !text.includes(cid) && !text.includes(sid),
    'B12-002 the other tenant’s class and session ids do not appear in the tenant admin’s class list',
  );
  ctx.route('GET', '/api/v1/b12/test/scrub', { need: 'any' }, () => ({
    rows: [
      { sessionId: sid, n: 1 },
      { classId: cA.id, n: 2 },
      { userId: aSt.id, n: 3 },
      { userId: ctx.identity.ensure('ST001').id, n: 4 },
    ],
    nested: { list: [{ actorId: ctx.identity.ensure('ST001').id }, { actorId: aSt.id }] },
  }));
  const sc = await call(tkA.st, 'GET', '/api/v1/b12/test/scrub');
  ok(
    sc.j.rows.length === 2 && sc.j.rows.every(x => [2, 3].includes(x.n)) && sc.j.nested.list.length === 1,
    'B12-002 list rows pointing at another tenant’s session, class or person are removed from responses (own rows stay)',
  );
  const sc2 = await call(adm.token, 'GET', '/api/v1/b12/test/scrub');
  ok(sc2.j.rows.length === 4, 'B12-002 the platform admin sees all rows');
  // suspension
  r = await call(adm.token, 'POST', '/api/v1/b12/tenants/acme/status', { status: 'suspended' });
  ok(r.s === 200, 'B12-001 a platform admin suspends a tenant');
  const sus = await call(tkA.st, 'GET', '/api/v1/dashboard/upcoming');
  ok(
    sus.s === 403 && sus.j.error === 'tenant_suspended',
    'B12-002 people of a suspended tenant are locked out',
  );
  ok(
    (await call(st1, 'GET', '/api/v1/dashboard/upcoming')).s === 200,
    'B12-002 other tenants are not affected',
  );
  await call(adm.token, 'POST', '/api/v1/b12/tenants/acme/status', { status: 'active' });
  ok(
    (await call(adm.token, 'POST', '/api/v1/b12/tenants/default/status', { status: 'suspended' })).s === 400,
    'B12-001 the default tenant cannot be suspended',
  );
  const mv = await call(adm.token, 'POST', '/api/v1/b12/tenants/acme/members', {
    userIds: [ctx.identity.ensure('ST002').id],
  });
  ok(
    mv.j.moved === 1 && T.of(ctx.identity.ensure('ST002')) === 'acme',
    'B12-001 a platform admin moves a person into a tenant',
  );
  await call(adm.token, 'POST', '/api/v1/b12/tenants/default/members', {
    userIds: [ctx.identity.ensure('ST002').id],
  });
  const g = await call(adm.token, 'GET', '/api/v1/b12/tenant/guard');
  ok(
    g.j.result.enforcing &&
      g.j.result.blockedParam >= 1 &&
      g.j.result.suspended >= 1 &&
      g.j.result.blockedAdmin >= 1,
    'B12-002 the guard counters show what was blocked: ' + JSON.stringify(g.j.result),
  );
}
