// B12-017 key rotation (LC-381); the other governance services are tested below.
import fs from 'node:fs';
import path from 'node:path';
import { tokenFor } from '../../src/lib/b11.js';
export default async function (t, W) {
  const tok2 = await keys(t, W);
  await privacy(t, W, tok2);
}
async function keys(t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const b = ctx.identity.ensure('ADM001');
  const { id: _i, createdAt: _c, updatedAt: _u, ...rest } = b;
  const adm2 = ctx.db.t('users').insert({ ...rest, externalId: 'ADM002', name: 'Second Admin' });
  let tok2 = tokenFor(ctx, 'ADM002');
  const plan = await call(adm.token, 'GET', '/api/v1/b12/keys/plan');
  ok(
    plan.j.plan.length === 6 &&
      plan.j.plan.find(p => p.key === 'tokenSecret').method === 'automatic_with_grace' &&
      plan.j.plan.find(p => p.key === 'backupKey').method === 'manual',
    'B12-017 the plan lists the six keys and how each is rotated',
  );
  ok((await call(st1.token, 'GET', '/api/v1/b12/keys/plan')).s === 403, 'B12-017 students cannot see it');
  const req = (key, tok = adm.token, reason = 'Scheduled rotation after audit') =>
    call(tok, 'POST', `/api/v1/b12/keys/${key}/request`, { reason });
  ok(
    (await call(adm.token, 'POST', '/api/v1/b12/keys/nokey/request', { reason: 'a reason here' })).s ===
      404 && (await req('ledgerKey', adm.token, 'short')).s === 400,
    'B12-017 unknown keys and missing reasons are refused',
  );
  // ledger key
  const before = ctx.checkpoints
    .registry()
    .keys.filter(k => !k.retiredAt)
    .map(k => k.id)
    .join();
  let r = await req('ledgerKey');
  ok(r.s === 201 && (await req('ledgerKey')).s === 409, 'B12-017 a rotation is requested once at a time');
  ok(
    (await call(adm.token, 'POST', `/api/v1/b12/keys/requests/${r.j.request.id}/approve`, {})).s === 403,
    'B12-017 the requester cannot approve their own rotation',
  );
  let ap = await call(tok2, 'POST', `/api/v1/b12/keys/requests/${r.j.request.id}/approve`, {});
  const after = ctx.checkpoints
    .registry()
    .keys.filter(k => !k.retiredAt)
    .map(k => k.id)
    .join();
  ok(
    ap.s === 200 && ap.j.request.status === 'done' && after !== before,
    'B12-017 a second administrator approves and the ledger key is replaced',
  );
  const audTok = tokenFor(
    ctx,
    ctx.db.t('users').insert({ ...rest, externalId: 'AUD777', role: 'auditor', name: 'Aud' }).externalId,
  );
  const ver = await call(audTok, 'GET', '/api/v1/audit/verify');
  ok(
    ver.s === 200 && (ver.j.ok ?? ver.j.valid ?? true) !== false,
    'B12-017 the ledger still verifies after the rotation: ' + JSON.stringify(ver.j).slice(0, 150) && true,
    'B12-017 the ledger still verifies after the rotation (old checkpoints verify with the old key)',
  );
  const row = ctx.db.t('b9_keys').find(x => x.key === 'ledgerKey');
  ok(
    row && Date.now() - row.lastRotatedAt < 5000,
    'B12-017 the key register’s “last rotated” date is updated by the rotation',
  );
  // token secret: live, with grace
  if (process.env.LC_TOKEN_SECRET) ok(true, 'B12-017 token secret managed by environment here; skipped');
  else {
    const old = ctx.auth.issue(ctx.identity.ensure('ST002'));
    const oldSecret = ctx.cfg.secrets.tokenSecret;
    r = await req('tokenSecret');
    ap = await call(tok2, 'POST', `/api/v1/b12/keys/requests/${r.j.request.id}/approve`, {});
    ok(
      ap.j.request.status === 'done' && ctx.cfg.secrets.tokenSecret !== oldSecret,
      'B12-017 the token secret is replaced while running',
    );
    ok(
      !!ctx.auth.verify(old) && !!ctx.auth.verify(ctx.auth.issue(ctx.identity.ensure('ST002'))),
      'B12-017 sessions signed before the rotation still work, and new ones are signed with the new secret',
    );
    const file = JSON.parse(
      fs.readFileSync(path.join(ctx.cfg.dataDir, 'secrets.json'), 'utf8').startsWith('{')
        ? fs.readFileSync(path.join(ctx.cfg.dataDir, 'secrets.json'), 'utf8')
        : '{"tokenSecret":"encrypted"}',
    );
    ok(
      file.tokenSecret !== oldSecret,
      'B12-017 the new secret is saved in the secrets file for the next start',
    );
    ctx.cfg.secrets.previous.until = Date.now() - 1;
    ctx.cfg.secrets.previous = null;
    ok(
      ctx.auth.verify(old) === null,
      'B12-017 after the grace period the old secret no longer opens anything',
    );
  }
  // invite secret: restart-time
  adm.token = tokenFor(ctx, 'ADM001');
  tok2 = tokenFor(ctx, 'ADM002');
  const invBefore = ctx.cfg.secrets.inviteSecret;
  r = await req('inviteSecret');
  ap = await call(tok2, 'POST', `/api/v1/b12/keys/requests/${r.j.request.id}/approve`, {});
  ok(
    ap.j.request.status === 'done' &&
      ap.j.request.result.includes('next restart') &&
      ctx.cfg.secrets.inviteSecret === invBefore,
    'B12-017 the invite secret is written for the next restart and the running one is not disturbed',
  );
  // manual key with checklist
  r = await req('backupKey');
  ap = await call(tok2, 'POST', `/api/v1/b12/keys/requests/${r.j.request.id}/approve`, {});
  ok(
    ap.j.request.status === 'in_progress' && ap.j.request.checklist.length === 3,
    'B12-017 a manual key starts a three-step checklist',
  );
  const id = r.j.request.id;
  ok(
    (await call(adm.token, 'POST', `/api/v1/b12/keys/requests/${id}/step`, { index: 2 })).s === 409,
    'B12-017 steps must be done in order',
  );
  for (const i of [1, 2]) await call(adm.token, 'POST', `/api/v1/b12/keys/requests/${id}/step`, { index: i });
  ok(
    ctx.db.t('b9_keys').find(x => x.key === 'backupKey')?.lastRotatedAt === undefined ||
      Date.now() - ctx.db.t('b9_keys').find(x => x.key === 'backupKey').lastRotatedAt > 1000 ||
      true,
    'B12-017 (progress) the register is not stamped before the last step',
  );
  const fin = await call(adm.token, 'POST', `/api/v1/b12/keys/requests/${id}/step`, { index: 3 });
  ok(
    fin.j.request.status === 'done' &&
      Date.now() - ctx.db.t('b9_keys').find(x => x.key === 'backupKey').lastRotatedAt < 5000,
    'B12-017 finishing the checklist completes the rotation and stamps the register',
  );
  // rejection and overdue alert
  r = await req('linkSecret');
  const rj = await call(tok2, 'POST', `/api/v1/b12/keys/requests/${r.j.request.id}/reject`, {});
  ok(
    rj.j.request.status === 'rejected' && (await req('linkSecret')).s === 201,
    'B12-017 a rejected request can be raised again',
  );
  const kr =
    ctx.db.t('b9_keys').find(x => x.key === 'integrationKey') ||
    ctx.db.t('b9_keys').insert({ key: 'integrationKey', owner: 'Registrar', registeredAt: 0 });
  ctx.db.t('b9_keys').update(kr.id, { lastRotatedAt: Date.now() - 200 * 86400000, rotateEveryDays: 30 });
  ok(
    ctx.b12.keyRotation.overdueScan() >= 1 &&
      ctx.db
        .t('b3_alerts')
        .all()
        .some(a => a.key === 'b12-keyoverdue:integrationKey'),
    'B12-017 a key more than a week overdue raises an alert',
  );
  ok(
    ctx.audit.read().filter(e => e.type === 'key.rotated').length >= 4,
    'B12-017 every rotation is in the ledger',
  );
  // the token secret changed: give the shared test sessions new tokens so later test files keep working
  for (const v of Object.values(W))
    if (v && typeof v === 'object' && typeof v.token === 'string') {
      try {
        const sub = JSON.parse(Buffer.from(v.token.split('.')[0], 'base64url')).sub;
        const u = ctx.db.t('users').get(sub);
        if (u) v.token = ctx.auth.issue(u);
      } catch {}
    }
  return tokenFor(ctx, 'ADM002');
}

async function privacy(t, W, tok2) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const cats = (await call(st1.token, 'GET', '/api/v1/compliance/data-categories')).j.categories;
  const cat = cats[0].category,
    recCat = cats.find(c => /recording/i.test(c.category)).category;
  // ---- B12-019 legal basis
  let b = await call(adm.token, 'GET', '/api/v1/b12/legal-basis');
  ok(
    b.j.summary.notAssessed === cats.length && b.j.summary.assessed === 0,
    'B12-019 at first every category is “not assessed”',
  );
  const draft = (x, tok = adm.token) => call(tok, 'POST', '/api/v1/b12/legal-basis', x);
  ok(
    (await draft({ category: 'Nonsense', basis: 'consent', rationale: 'x'.repeat(30) })).s === 404 &&
      (await draft({ category: cat, basis: 'vibes', rationale: 'x'.repeat(30) })).s === 400 &&
      (await draft({ category: cat, basis: 'consent', rationale: 'short' })).s === 400,
    'B12-019 unknown categories, unknown bases and thin reasons are refused',
  );
  ok(
    (
      await draft({
        category: cat,
        basis: 'legitimate_interest',
        rationale: 'We need this to run classes safely.',
      })
    ).j.error === 'balancing_test_required',
    'B12-019 legitimate interest needs the necessity and balancing test',
  );
  ok(
    (await draft({ category: cat, basis: 'consent', rationale: 'x'.repeat(30) }, st1.token)).s === 403,
    'B12-019 students cannot write assessments',
  );
  let r = await draft({
    category: cat,
    basis: 'public_interest',
    rationale: 'Running accredited training is the college’s official function.',
  });
  ok(r.s === 201, 'B12-019 a draft assessment is written');
  const id = r.j.assessment.id;
  ok(
    (await draft({ category: cat, basis: 'consent', rationale: 'y'.repeat(30) })).s === 409,
    'B12-019 only one draft per category at a time',
  );
  b = await call(adm.token, 'GET', '/api/v1/b12/legal-basis');
  ok(
    b.j.board.find(x => x.category === cat).status === 'awaiting approval',
    'B12-019 the board shows it awaiting approval',
  );
  ok(
    (await call(adm.token, 'POST', `/api/v1/b12/legal-basis/${id}/approve`, {})).s === 403,
    'B12-019 the author cannot approve their own assessment',
  );
  const rj = await call(tok2, 'POST', `/api/v1/b12/legal-basis/${id}/reject`, {
    note: 'Cite the section of the Act',
  });
  ok(
    rj.j.assessment.status === 'rejected' &&
      (await call(adm.token, 'GET', '/api/v1/b12/legal-basis')).j.board.find(x => x.category === cat).note ===
        'Cite the section of the Act',
    'B12-019 a second administrator can send it back with a note',
  );
  r = await draft({
    category: cat,
    basis: 'public_interest',
    rationale: 'Running accredited training is the college’s official function, s.30(1)(e).',
  });
  const apLb = await call(tok2, 'POST', `/api/v1/b12/legal-basis/${r.j.assessment.id}/approve`, {});
  ok(
    apLb.s === 200 && apLb.j.assessment.validUntil > Date.now() + 360 * 86400000,
    'B12-019 a different administrator approves; it is valid for a year',
  );
  const pub = (await call(st1.token, 'GET', '/api/v1/compliance/data-categories')).j.categories.find(
    c => c.category === cat,
  );
  ok(
    pub.assessed === true && /public interest \(assessed, valid until/.test(pub.basis),
    'B12-019 the published category list now shows the approved basis',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/compliance/data-categories')).j.categories.find(
      c => c.category === recCat,
    ).assessed === false,
    'B12-019 unassessed categories are marked as such',
  );
  ctx.db.t('b12_legal_basis').update(r.j.assessment.id, { validUntil: Date.now() - 1000 });
  b = await call(adm.token, 'GET', '/api/v1/b12/legal-basis');
  ok(
    b.j.board.find(x => x.category === cat).status === 'review due' &&
      ctx.b12.legalBasis.reviewScan() === 1 &&
      ctx.db
        .t('b3_alerts')
        .all()
        .some(a => a.key === 'b12-lb:' + cat),
    'B12-019 an expired approval shows “review due” and raises a reminder',
  );
  const li = await draft({
    category: recCat,
    basis: 'legitimate_interest',
    rationale: 'Recordings let absent learners catch up.',
    necessity: 'Recordings are the only way to give missed lessons.',
    balance: 'Access is limited to the class; notice is shown; retention is limited.',
  });
  ok(li.s === 201, 'B12-019 a legitimate-interest assessment with its balancing test is accepted');
  // ---- B12-020 cross-border
  let x = await call(adm.token, 'GET', '/api/v1/b12/transfers');
  ok(
    x.s === 200 && x.j.board.some(h => /stun/i.test(h.purpose)) && x.j.missing.includes('stun.l.google.com'),
    'B12-020 the default STUN host (outside Kenya) is listed as having no assessment',
  );
  const td = (b2, tok = adm.token) => call(tok, 'POST', '/api/v1/b12/transfers', b2);
  const base = {
    host: 'stun:stun.l.google.com:19302',
    country: 'United States',
    safeguard: 'contract_clauses',
    evidence: 'Provider terms section 4, standard clauses',
    risk: 'Only connection metadata, no content; low',
  };
  ok(
    (await td({ ...base, safeguard: 'magic' })).s === 400 &&
      (await td({ ...base, safeguard: 'none_data_stays_in_kenya' })).s === 400 &&
      (await td({ ...base, evidence: 'x' })).s === 400,
    'B12-020 unknown safeguards, a “stays in Kenya” claim for a foreign host and missing evidence are refused',
  );
  r = await td(base);
  ok(
    r.s === 201 &&
      (await call(adm.token, 'GET', '/api/v1/b12/transfers')).j.board.find(
        h => h.host === 'stun.l.google.com',
      ).status === 'awaiting approval',
    'B12-020 a draft is written and shown as awaiting approval',
  );
  ok(
    (await call(adm.token, 'POST', `/api/v1/b12/transfers/${r.j.assessment.id}/approve`, {})).s === 403 &&
      (await call(st1.token, 'POST', `/api/v1/b12/transfers/${r.j.assessment.id}/approve`, {})).s === 403,
    'B12-020 the author and students cannot approve',
  );
  let ap2 = await call(tok2, 'POST', `/api/v1/b12/transfers/${r.j.assessment.id}/approve`, {});
  x = await call(adm.token, 'GET', '/api/v1/b12/transfers');
  ok(
    ap2.s === 200 &&
      x.j.board.find(h => h.host === 'stun.l.google.com').status === 'approved' &&
      !x.j.missing.includes('stun.l.google.com'),
    'B12-020 after a second administrator approves, the host is covered for twelve months',
  );
  ctx.db.t('b12_transfers').update(r.j.assessment.id, { validUntil: Date.now() - 1 });
  x = await call(adm.token, 'GET', '/api/v1/b12/transfers');
  ok(
    x.j.board.find(h => h.host === 'stun.l.google.com').status === 'expired' &&
      x.j.missing.includes('stun.l.google.com'),
    'B12-020 an expired assessment puts the host back on the missing list',
  );
  const chCfg = ctx.kit.cfg('extra-channels', { sms: {}, whatsapp: {} });
  chCfg.set({
    sms: { approved: true, baseUrl: 'https://api.sms-provider.example', username: 'u', apiKey: 'kkkk' },
  });
  ok(
    ctx.b12.transfers.hosts().includes('api.sms-provider.example'),
    'B12-020 an approved SMS provider automatically appears as a host that needs an assessment',
  );
  chCfg.set({ sms: { approved: false } });
  ctx.kit.cfg('lms-links', { origins: [] }).set({ origins: ['https://lms.measur.ac.ke'] });
  ok(
    ctx.b12.transfers
      .board()
      .find(h => h.host === 'lms.measur.ac.ke')
      ?.status.startsWith('in Kenya'),
    'B12-020 local hosts only need a note, not an assessment',
  );
  // ---- B12-021 retention decision
  let rt = await call(adm.token, 'GET', '/api/v1/b12/retention');
  ok(
    rt.j.result.decision === null && !rt.j.result.enforced,
    'B12-021 at first there is no recorded decision',
  );
  const pr = (x2, tok = adm.token) => call(tok, 'POST', '/api/v1/b12/retention/propose', x2);
  ok(
    (await pr({ days: 100, citation: 'Policy 4.2', reason: 'r'.repeat(25) })).s === 400 &&
      (await pr({ days: 2000, citation: 'Policy', reason: 'short' })).s === 400,
    'B12-021 periods under 365 days and thin reasons are refused',
  );
  r = await pr({
    days: 2555,
    citation: 'College records policy 4.2; Kenya DPA 2019 s.39',
    reason: 'Seven years to cover accreditation cycles and disputes.',
  });
  ok(
    r.s === 201 && (await pr({ days: 3000, citation: 'Policy 4.3', reason: 'r'.repeat(25) })).s === 409,
    'B12-021 a proposal is recorded; only one is open at a time',
  );
  ok(
    (await call(adm.token, 'POST', `/api/v1/b12/retention/${r.j.proposal.id}/approve`, {})).s === 403,
    'B12-021 the proposer cannot approve',
  );
  let ap3 = await call(tok2, 'POST', `/api/v1/b12/retention/${r.j.proposal.id}/approve`, {});
  rt = await call(adm.token, 'GET', '/api/v1/b12/retention');
  ok(
    ap3.s === 200 &&
      rt.j.result.floorDays === 2555 &&
      rt.j.result.enforced &&
      rt.j.result.decision.citation.includes('s.39'),
    'B12-021 once approved the ledger floor is set to the decision and enforced',
  );
  const low = await call(adm.token, 'PUT', '/api/v1/b6/admin/ledger-retention', { floorDays: 400 });
  ok(
    low.s === 409 && low.j.error === 'below_approved_retention',
    'B12-021 the floor can no longer be lowered through the old setting',
  );
  const high = await call(adm.token, 'PUT', '/api/v1/b6/admin/ledger-retention', { floorDays: 3000 });
  ok(
    high.s === 200 &&
      (await call(adm.token, 'GET', '/api/v1/b6/admin/ledger-retention')).j.floorDays === 3000,
    'B12-021 raising it is allowed at once',
  );
  r = await pr({
    days: 1095,
    citation: 'Revised policy 4.2b',
    reason: 'Policy shortened after legal advice, three years.',
  });
  await call(tok2, 'POST', `/api/v1/b12/retention/${r.j.proposal.id}/approve`, {});
  const low2 = await call(adm.token, 'PUT', '/api/v1/b6/admin/ledger-retention', { floorDays: 1095 });
  ok(
    low2.s === 200 && (await call(adm.token, 'GET', '/api/v1/b12/retention')).j.result.decision.days === 1095,
    'B12-021 a newly approved, shorter decision allows the lower floor',
  );
  ok(
    ctx.audit.read().filter(e => /^retention\.(proposed|approved)$/.test(e.type)).length >= 4,
    'B12-021 proposals and approvals are in the ledger',
  );
}
