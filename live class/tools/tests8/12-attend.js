// Known-answer tests for B8-015..B8-028 (attendance & learner support).
import { mkClass, mkAtt, ended, YEAR, HOUR, DAY } from '../lib/mk8.js';
import crypto from 'node:crypto';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, tr2, st1, U } = W;
  const A = p => call(adm.token, 'GET', p);
  const q = o => '?' + new URLSearchParams(o);
  const uid = e => ctx.identity.ensure(e).id;
  const nm = e => ctx.kit.userName(uid(e));
  const cls = mkClass(ctx, { title: 'B8 attend' });
  const base = YEAR(0);
  // B8-015
  const S = ended(ctx, cls, base + 4 * HOUR);
  const first = S.plannedStart + 8 * 60000;
  mkAtt(ctx, S, 'ST001', 'late', { first });
  ctx.db
    .t('media_events')
    .insert({ sessionId: S.id, userId: uid('ST001'), state: 'permission_denied', ts: first - 60000 });
  mkAtt(ctx, S, 'ST002', 'late', { first });
  ctx.db.t('memberships').insert({
    sessionId: S.id,
    userId: uid('ST002'),
    role: 'student',
    state: 'active',
    joinedAt: first - 5 * 60000,
    admittedAt: first,
  });
  mkAtt(ctx, S, 'ST003', 'late', { first });
  ctx.db.t('quality').insert({
    sessionId: S.id,
    userId: uid('ST003'),
    rttMs: 600,
    lossPct: 1,
    kbps: 900,
    tier: 'poor',
    ts: first,
  });
  mkAtt(ctx, S, 'ST004', 'late', { first });
  let r = (await A(`/api/v1/sessions/${S.id}/b8/late-causes`)).j;
  const cz = n => r.rows.find(x => x.name === nm(n))?.cause;
  ok(
    cz('ST001') === 'device or permission failure' &&
      cz('ST002') === 'waited in the lobby' &&
      cz('ST003') === 'poor network' &&
      cz('ST004') === 'no recorded cause' &&
      r.rows.every(x => x.lateMin === 8),
    'B8-015 four causes attributed by rule: ' + JSON.stringify(r.rows),
  );
  ok(
    (await call(st1.token, 'GET', `/api/v1/sessions/${S.id}/b8/late-causes`)).s === 403,
    'B8-015 student refused',
  );
  // B8-016
  const S2 = ended(ctx, cls, base + DAY + 4 * HOUR);
  for (const e of ['ST001', 'ST002', 'ST003']) mkAtt(ctx, S2, e, 'left_early');
  const ME = ctx.db.t('mevents');
  ME.insert({ sessionId: S2.id, userId: uid('ST001'), type: 'voluntary_left', ts: 1 });
  ME.insert({ sessionId: S2.id, userId: uid('ST002'), type: 'disconnected', ts: 1 });
  ME.insert({ sessionId: S2.id, userId: uid('ST002'), type: 'timeout_left', ts: 2 });
  r = (await A(`/api/v1/sessions/${S2.id}/b8/early-exits`)).j;
  const ce = n => r.rows.find(x => x.name === nm(n))?.class;
  ok(
    ce('ST001') === 'deliberate leave' && ce('ST002') === 'dropped connection' && ce('ST003') === 'unknown',
    'B8-016 deliberate / dropped / unknown: ' + JSON.stringify(r.rows),
  );
  // B8-017 (hour 4 on Mondays of 2035 → cell Mon 04:00), expected counted independently over the whole store
  r = (await A('/api/v1/b8/attend/heatmap?cohortId=C2026-ICT')).j;
  const cell = r.rows.find(x => x.weekday === 'Sat' && x.hour === 4);
  let a17 = 0,
    n17 = 0,
    c17 = 0;
  for (const s of ctx.db.t('sessions').all()) {
    const c = ctx.db.t('classes').get(s.classId);
    if (c?.cohortId !== 'C2026-ICT' || !['ended', 'archived'].includes(s.status)) continue;
    const p = new Date((s.actualStart || s.plannedStart) + 3 * HOUR);
    if (p.getUTCDay() !== 6 || p.getUTCHours() !== 4) continue;
    c17++;
    for (const a of ctx.db.t('attendance').where(x => x.sessionId === s.id)) {
      const st = a.officialStatus;
      if (['present', 'late', 'left_early'].includes(st)) {
        a17++;
        n17++;
      } else if (st === 'absent') n17++;
    }
  }
  ok(
    cell && cell.classes === c17 && cell.attended === a17 && cell.counted === n17 && /<svg/.test(r.svg),
    `B8-017 Sat 04:00 cell ${a17}/${n17} over ${c17} classes matches an independent count: ` +
      JSON.stringify(cell),
  );
  ok((await A('/api/v1/b8/attend/heatmap?cohortId=NOPE')).s === 400, 'B8-017 unknown cohort refused');
  // B8-018 independent brute-force search for k
  const stu = uid('ST001');
  let A18 = 0,
    N18 = 0;
  for (const s of ctx.db.t('sessions').all()) {
    if (
      ctx.db.t('classes').get(s.classId)?.cohortId !== 'C2026-ICT' ||
      !['ended', 'archived'].includes(s.status)
    )
      continue;
    const a = ctx.db.t('attendance').find(x => x.sessionId === s.id && x.userId === stu);
    if (!a) continue;
    if (['present', 'late', 'left_early'].includes(a.officialStatus)) {
      A18++;
      N18++;
    } else if (a.officialStatus === 'absent') N18++;
  }
  let k18 = 0;
  while ((A18 + k18) / (N18 + k18) < 0.9 && k18 < 1000) k18++;
  const g = (await call(st1.token, 'GET', '/api/v1/b8/attend/goal?cohortId=C2026-ICT&target=90')).j.result;
  ok(
    g.attended === A18 && g.counted === N18 && g.classesNeededInARow === k18,
    `B8-018 needs ${k18} in a row (found by search) from ${A18}/${N18}: ` + JSON.stringify(g),
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b8/attend/goal?cohortId=C2026-BUS&target=90')).s === 403,
    'B8-018 student of another cohort refused',
  );
  // 2036-2037 data for B8-019/027/028 : five ended classes with fixed offsets
  const c5 = mkClass(ctx, { title: 'B8 five' });
  const b5 = YEAR(9);
  const OFF = {
    ST001: [-3, -3, -3, -3, -3],
    ST002: [0, 0, 0, 0, 0],
    ST003: [4, 4, 4, 4, 4],
    ST004: [10, 10, 10, 10, 2],
    ST005: [20, 20, 0, 20, 20],
  };
  const five = [0, 1, 2, 3, 4].map(j => {
    const s = ended(ctx, c5, b5 + j * DAY + 9 * HOUR);
    for (const [e, o] of Object.entries(OFF))
      mkAtt(ctx, s, e, o[j] > 5 ? 'late' : 'present', { first: s.plannedStart + o[j] * 60000 });
    return s;
  });
  mkAtt(ctx, five[2], 'TR002', 'present', { first: null });
  // B8-019
  r = (await A('/api/v1/b8/attend/lateness-notices?cohortId=C2026-ICT&k=3&n=5')).j;
  const secs = r.html.match(/<section[\s\S]*?<\/section>/g) || [];
  ok(
    r.rows.length === 2 &&
      [nm('ST004'), nm('ST005')].every(n => r.rows.some(x => x.name === n && x.late === 4)) &&
      secs.length === 2 &&
      secs.every(s => r.rows.some(x => x.sha256 === crypto.createHash('sha256').update(s).digest('hex'))),
    'B8-019 two chronically late students, SHA-256 equals hash of each notice: ' + JSON.stringify(r.rows),
  );
  ok(
    ctx.db.t('b8_lateness_notices').count(x => x.cohortId === 'C2026-ICT') === 2,
    'B8-019 issue recorded once per student',
  );
  await A('/api/v1/b8/attend/lateness-notices?cohortId=C2026-ICT&k=3&n=5');
  ok(
    ctx.db.t('b8_lateness_notices').count(x => x.cohortId === 'C2026-ICT') === 2,
    'B8-019 reissue of identical notice not duplicated',
  );
  ok(
    (await call(tr.token, 'GET', '/api/v1/b8/attend/lateness-notices?cohortId=C2026-BUS')).s === 403,
    'B8-019 trainer of another cohort refused',
  );
  // B8-020
  const C = ctx.db.t('att_corrections');
  const old = C.insert({
      sessionId: S.id,
      attendanceId: 'x',
      userId: uid('ST001'),
      kind: 'technical',
      status: 'pending',
      reason: 'Internet outage for an hour',
      createdAt: Date.now() - 72 * HOUR,
    }),
    shortR = C.insert({
      sessionId: S.id,
      attendanceId: 'x',
      userId: uid('ST002'),
      kind: 'dispute',
      status: 'pending',
      reason: 'x',
    }),
    fine = C.insert({
      sessionId: S.id,
      attendanceId: 'x',
      userId: uid('ST003'),
      kind: 'dispute',
      status: 'pending',
      reason: 'Power cut at my home',
    });
  r = (await A('/api/v1/b8/attend/excusal-backlog')).j;
  ok(
    r.rows.length === 2 &&
      r.rows.some(x => x.problem === 'over SLA') &&
      r.rows.some(x => x.problem === 'reason too short'),
    'B8-020 over-SLA and too-short flagged, the fine one not: ' + JSON.stringify(r.rows),
  );
  await ctx.kit.automations.get('excusal-evidence-checker').run(true);
  const cnt = () => ctx.db.t('notifications').count(n => n.type === 'attendance.correction_reminder');
  const c1 = cnt();
  await ctx.kit.automations.get('excusal-evidence-checker').run(true);
  ok(c1 >= 2 && cnt() === c1, 'B8-020 reviewers nudged once per request (re-run adds none): ' + c1);
  // B8-021
  const S3 = ended(ctx, cls, base + 2 * DAY + 4 * HOUR);
  mkAtt(ctx, S3, 'ST001', 'present', { gaps: 2, gapMs: 360000, multi: 2, attendedMs: 1200000 });
  r = (await A(`/api/v1/sessions/${S3.id}/b8/attendance-confidence`)).j;
  ok(
    r.rows[0].score === 50,
    'B8-021 100 −10 (2 gaps) −10 (10% gap time) −15 (devices) −15 (<half present) = 50: ' +
      JSON.stringify(r.rows[0]),
  );
  // B8-022
  for (const s of [S, S2, S3])
    ME.insert({ sessionId: s.id, userId: uid('ST002'), type: 'multi_device_detected', ts: Date.now() });
  ME.insert({ sessionId: S.id, userId: uid('ST003'), type: 'multi_device_detected', ts: Date.now() });
  r = (await A('/api/v1/b8/attend/account-sharing')).j;
  ok(
    r.rows.length === 1 && r.rows[0].student === nm('ST002') && r.rows[0].classes === 3,
    'B8-022 only the account with 3 classes listed: ' + JSON.stringify(r.rows),
  );
  // B8-023 independent residual for TR001
  r = (await A('/api/v1/b8/attend/trainer-baseline?minRecords=1')).j;
  const coh = {};
  const per = {};
  for (const s of ctx.db.t('sessions').all()) {
    if (!['ended', 'archived'].includes(s.status)) continue;
    const c = ctx.db.t('classes').get(s.classId);
    if (!c) continue;
    let a = 0,
      n = 0;
    for (const x of ctx.db.t('attendance').where(x => x.sessionId === s.id)) {
      if (['present', 'late', 'left_early'].includes(x.officialStatus)) {
        a++;
        n++;
      } else if (x.officialStatus === 'absent') n++;
    }
    coh[c.cohortId] ||= { a: 0, n: 0 };
    coh[c.cohortId].a += a;
    coh[c.cohortId].n += n;
    const l = s.substituteLeadId || c.leadId;
    (per[l] ||= []).push([c.cohortId, a, n]);
  }
  const L = uid('TR001');
  let AA = 0,
    NN = 0,
    EE = 0;
  for (const [c, a, n] of per[L]) {
    AA += a;
    NN += n;
    EE += coh[c].n ? (n * coh[c].a) / coh[c].n : 0;
  }
  const row23 = r.rows.find(x => x.trainer === nm('TR001'));
  ok(
    row23 &&
      row23.records === NN &&
      Math.abs(row23.residualPts - Math.round((1000 * (AA - EE)) / NN) / 10) < 0.11,
    'B8-023 residual matches independent calculation ' +
      ((100 * (AA - EE)) / NN).toFixed(2) +
      ': ' +
      JSON.stringify(row23),
  );
  ok((await call(tr.token, 'GET', '/api/v1/b8/attend/trainer-baseline')).s === 403, 'B8-023 trainer refused');
  // B8-024 independent offsets
  r = (await A('/api/v1/b8/attend/arrival-curve?cohortId=C2026-ICT')).j;
  const offs = [];
  for (const s of ctx.db.t('sessions').all()) {
    if (
      ctx.db.t('classes').get(s.classId)?.cohortId !== 'C2026-ICT' ||
      !['ended', 'archived'].includes(s.status)
    )
      continue;
    for (const a of ctx.db.t('attendance').where(x => x.sessionId === s.id))
      if (a.computed?.firstAdmittedAt)
        offs.push(Math.round((a.computed.firstAdmittedAt - s.plannedStart) / 60000));
  }
  offs.sort((x, y) => x - y);
  const med =
    offs.length % 2 ? offs[offs.length >> 1] : (offs[offs.length / 2 - 1] + offs[offs.length / 2]) / 2;
  ok(
    r.n === offs.length &&
      r.medianMin === med &&
      r.rows.reduce((s, x) => s + x.students, 0) === offs.length &&
      r.recommendedOpenBeforeMin >= 5 &&
      r.recommendedOpenBeforeMin <= 30,
    'B8-024 n=' +
      offs.length +
      ' median ' +
      med +
      ' match: ' +
      JSON.stringify({ n: r.n, med: r.medianMin, rec: r.recommendedOpenBeforeMin }),
  );
  // B8-025
  const mc = mkClass(ctx, { title: 'Catch class' });
  const MS = ended(ctx, mc, YEAR(7) + 9 * HOUR);
  mkAtt(ctx, MS, 'ST001', 'absent');
  ctx.db.t('recordings').insert({
    sessionId: MS.id,
    state: 'stopped',
    startedAt: MS.actualStart,
    stoppedAt: MS.actualStart + 30 * 60000,
    chunks: [],
  });
  for (let i = 0; i < 2; i++)
    ctx.db.t('materials').insert({ sessionId: MS.id, status: 'published', name: 'f' + i });
  ctx.db.t('quizzes').insert({
    sessionId: MS.id,
    title: 'q1',
    kind: 'quiz',
    questions: [],
    status: 'closed',
    timeLimitSec: 900,
  });
  ctx.db.t('quizzes').insert({
    sessionId: MS.id,
    title: 'q2',
    kind: 'quiz',
    questions: [],
    status: 'closed',
    timeLimitSec: null,
  });
  r = (await call(st1.token, 'GET', '/api/v1/b8/attend/catch-up-plan?cohortId=C2026-ICT')).j;
  const pl = r.rows.find(x => x.title === 'Catch class');
  ok(
    pl && pl.replayMin === 30 && pl.files === 2 && pl.quizzes === 2 && pl.studyMin === 30 + 10 + 15 + 10,
    'B8-025 30 replay + 2×5 files + 15 + 10 quiz minutes = 65: ' + JSON.stringify(pl),
  );
  ok(
    (
      await call(
        st1.token,
        'GET',
        `/api/v1/b8/attend/catch-up-plan?cohortId=C2026-ICT&studentId=${uid('ST002')}`,
      )
    ).j.rows.some(x => x.title === 'Catch class'),
    'B8-025 studentId ignored for students: own plan returned',
  );
  // B8-026 : independent grouping over all series
  const nc = mkClass(ctx, { title: 'B8 nudge' });
  const N1 = ended(ctx, nc, YEAR(8) + 9 * HOUR),
    N2 = ended(ctx, nc, YEAR(8) + DAY + 9 * HOUR);
  mkAtt(ctx, N1, 'ST010', 'absent');
  mkAtt(ctx, N1, 'ST011', 'absent');
  mkAtt(ctx, N2, 'ST010', 'present');
  mkAtt(ctx, N2, 'ST011', 'absent');
  ctx.db
    .t('notifications')
    .insert({ userId: uid('ST010'), type: 'absence.followup', sessionId: N1.id, read: false });
  r = (await A('/api/v1/b8/attend/nudge-uplift')).j;
  const gN = { n: 0, k: 0 },
    gM = { n: 0, k: 0 };
  const bySeries = {};
  for (const s of ctx.db
    .t('sessions')
    .all()
    .filter(s => ['ended', 'archived'].includes(s.status) && ctx.db.t('classes').get(s.classId))
    .sort((a, b) => (a.actualStart || a.plannedStart) - (b.actualStart || b.plannedStart)))
    (bySeries[s.classId] ||= []).push(s);
  for (const l of Object.values(bySeries))
    for (let i = 0; i + 1 < l.length; i++)
      for (const a of ctx.db
        .t('attendance')
        .where(x => x.sessionId === l[i].id && x.officialStatus === 'absent')) {
        const nx = ctx.db.t('attendance').find(x => x.sessionId === l[i + 1].id && x.userId === a.userId);
        if (!nx) continue;
        const g = ctx.db
          .t('notifications')
          .count(n => n.userId === a.userId && n.sessionId === l[i].id && /absence|catch/i.test(n.type))
          ? gN
          : gM;
        g.n++;
        if (['present', 'late', 'left_early'].includes(nx.officialStatus)) g.k++;
      }
  ok(
    r.rows[0].n === gN.n &&
      r.rows[0].returned === gN.k &&
      r.rows[1].n === gM.n &&
      r.rows[1].returned === gM.k &&
      gN.n >= 1,
    `B8-026 followed-up ${gN.k}/${gN.n}, not ${gM.k}/${gM.n} match independent grouping: ` +
      JSON.stringify(r.rows),
  );
  // B8-027
  r = (await A('/api/v1/b8/attend/roll-reconcile?cohortId=C2026-ICT&last=60')).j;
  const rec5 = five.map(s => r.rows.find(x => x.date === s.actualStart));
  ok(
    rec5.every(Boolean) &&
      rec5.every(
        (x, i) =>
          x.missing === ctx.portal.cohortMembers('C2026-ICT').length - 5 && x.extra === (i === 2 ? 1 : 0),
      ),
    'B8-027 every other enrolled student lacks a row in each of the five classes; one extra row (a trainer) in class 3: ' +
      JSON.stringify(rec5),
  );
  // B8-028
  r = (await A('/api/v1/b8/attend/punctuality-bands?cohortId=C2026-ICT&last=5')).j;
  ok(
    r.rows.map(x => x.onTimePct).join() === '40,40,60,40,40' &&
      r.rows[0].onTime === 2 &&
      r.rows[0].upTo5 === 1 &&
      r.rows[0].upTo15 === 1 &&
      r.rows[0].over15 === 1,
    'B8-028 bands 2/1/1/1 and on-time % series 40,40,60,40,40: ' +
      JSON.stringify(r.rows.map(x => x.onTimePct)),
  );
  ok(r.trendPts === -5, 'B8-028 last class 40% vs previous mean 45% = −5 points: ' + r.trendPts);
}
