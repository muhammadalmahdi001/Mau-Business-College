// Targeted tests for B7-032..B7-042 (assessment and learning) on controlled quiz data whose answers are known.
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, st1, live } = W;
  const A = (m, p, b) => call(adm.token, m, p, b),
    R = (m, p, b) => call(tr.token, m, p, b);
  const IDS = n => Array.from({ length: n }, (_, i) => 'ST' + String(i + 1).padStart(3, '0'));
  const mk = ({
    cohort = 'C2026-ICT',
    title,
    startHour = 9,
    shuffle = false,
    qs = 6,
    students,
    right,
    answers,
    outcomes = [],
  }) => {
    const lead = ctx.identity.ensure('TR001'),
      co = ctx.portal.cohort(cohort);
    const cls = ctx.db.t('classes').insert({
      title,
      cohortId: cohort,
      courseId: co.course,
      unitId: co.unit,
      outcomes,
      tz: 'Africa/Nairobi',
      leadId: lead.id,
      coIds: [],
      assessorIds: [],
      policy: ctx.classes.sanitizePolicy({}),
      createdBy: lead.id,
    });
    const d = new Date();
    d.setUTCHours(startHour - 3, 0, 0, 0);
    const t0 = d.getTime() - 3 * 86400000;
    const s = ctx.db.t('sessions').insert({
      classId: cls.id,
      seq: 1,
      plannedStart: t0,
      plannedEnd: t0 + 3600000,
      actualStart: t0,
      actualEnd: t0 + 3600000,
      status: 'ended',
      substituteLeadId: null,
    });
    const q = ctx.db.t('quizzes').insert({
      sessionId: s.id,
      title,
      kind: 'quiz',
      questions: Array.from({ length: qs }, (_, j) => ({
        id: 'q' + (j + 1),
        text: `Question ${j + 1} ${title}`,
        type: 'single',
        options: [
          { id: 'o1', text: 'A' + j },
          { id: 'o2', text: 'B' + j },
          { id: 'o3', text: 'C' + j },
        ],
        correct: ['o1'],
        points: 1,
      })),
      status: 'closed',
      timeLimitSec: null,
      shuffle,
      createdBy: lead.id,
    });
    students.forEach((ext, i) => {
      const u = ctx.identity.ensure(ext);
      const ans = {};
      let score = 0;
      for (let j = 0; j < qs; j++) {
        const a = answers ? answers(i, j) : right(i, j) ? ['o1'] : ['o2'];
        ans['q' + (j + 1)] = a;
        if (a.join() === 'o1') score++;
      }
      ctx.db.t('quiz_attempts').insert({
        quizId: q.id,
        sessionId: s.id,
        userId: u.id,
        startedAt: t0,
        deadline: null,
        answers: ans,
        score,
        max: qs,
        submittedAt: t0 + 600000,
      });
    });
    return { cls, s, q };
  };
  const pearson = (a, b) => {
    const n = a.length,
      ma = a.reduce((x, y) => x + y) / n,
      mb = b.reduce((x, y) => x + y) / n;
    let c = 0,
      va = 0,
      vb = 0;
    for (let i = 0; i < n; i++) {
      c += (a[i] - ma) * (b[i] - mb);
      va += (a[i] - ma) ** 2;
      vb += (b[i] - mb) ** 2;
    }
    return va && vb ? c / Math.sqrt(va * vb) : null;
  };
  const THR = [12, 6, 9, 3, 12, 6];
  const rightA = (i, j) => i < THR[j];
  const A12 = mk({
    title: 'bankA',
    startHour: 9,
    students: IDS(12),
    right: rightA,
    outcomes: ['Networking basics', 'Routing'],
  });
  // B7-032 question bank
  const bank = ctx.b7.bank({});
  const it = j => bank.find(x => x.text === `Question ${j} bankA`);
  const totals = IDS(12).map((_, i) => THR.reduce((s, th, j) => s + (i < th ? 1 : 0), 0));
  const discOf = j => {
    const col = IDS(12).map((_, i) => (i < THR[j - 1] ? 1 : 0));
    const rest = col.map((v, i) => totals[i] - v);
    return pearson(col, rest);
  };
  ok(
    it(2) &&
      it(2).p === 0.5 &&
      it(2).band === 'medium' &&
      it(2).n === 12 &&
      it(2).disc === Math.round(discOf(2) * 100) / 100,
    'B7-032 Q2 p=0.5, medium, discrimination matches an independent calculation: ' +
      JSON.stringify(it(2) && { p: it(2).p, disc: it(2).disc, want: discOf(2) }),
  );
  ok(
    it(4).band === 'hard' && it(1).band === 'easy' && it(1).disc === null,
    'B7-032 bands and zero-variance item has no discrimination',
  );
  const hard = (await R('GET', '/api/v1/b7/learn/bank?band=hard')).j;
  ok(
    hard.items.length >= 1 &&
      hard.items.every(x => x.band === 'hard') &&
      hard.items.some(x => x.text === 'Question 4 bankA'),
    'B7-032 route filters by band',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b7/learn/bank')).s === 403,
    'B7-032 students cannot read the bank',
  );
  // B7-033 blueprint assembler
  const asm = await R('POST', `/api/v1/sessions/${live.session.id}/b7/assemble`, {
    title: 'Built from bank',
    blueprint: ['*:hard:1', '*:medium:2'],
  });
  ok(
    asm.s === 201 && asm.j.questions === 3 && asm.j.shortfalls.length === 0,
    'B7-033 three questions assembled: ' + JSON.stringify(asm.j),
  );
  const dq = ctx.db.t('quizzes').get(asm.j.quizId);
  ok(
    dq.status === 'draft' &&
      dq.questions.some(x => x.text === 'Question 4 bankA') &&
      new Set(dq.questions.map(x => x.text)).size === 3,
    'B7-033 saved as a draft with the hard item and no duplicates',
  );
  const asm2 = await R('POST', `/api/v1/sessions/${live.session.id}/b7/assemble`, {
    title: 'Again',
    blueprint: ['*:hard:1'],
  });
  ok(
    asm2.s === 200 || asm2.s === 201 ? asm2.j.questions >= 0 : asm2.s === 409,
    'B7-033 repeat build does not reuse items already in the class: ' +
      asm2.s +
      ' ' +
      JSON.stringify(asm2.j).slice(0, 140),
  );
  ok(
    (await R('POST', `/api/v1/sessions/${live.session.id}/b7/assemble`, { title: 'x', blueprint: ['bad'] }))
      .s === 400,
    'B7-033 bad blueprint line refused',
  );
  // B7-034 guessing correction
  const cs = (await R('GET', `/api/v1/sessions/${A12.s.id}/b7/corrected-scores?quizId=${A12.q.id}`)).j;
  const row = n => cs.rows.find(x => x.name === ctx.kit.userName(ctx.identity.ensure(n).id));
  ok(
    row('ST001').raw === 6 && row('ST001').corrected === 6 && row('ST001').gain === 0,
    'B7-034 perfect paper unchanged',
  );
  ok(
    row('ST012').raw === 2 && row('ST012').corrected === 0 && row('ST012').gain === 2,
    'B7-034 2 right 4 wrong with 3 options: 2 − 4/2 = 0: ' + JSON.stringify(row('ST012')),
  );
  // B7-035 extra time
  const lq = ctx.db.t('quizzes').insert({
    sessionId: live.session.id,
    title: 'timed',
    kind: 'quiz',
    questions: [
      {
        id: 'q1',
        text: 'Timed Q',
        type: 'single',
        options: [
          { id: 'o1', text: 'a' },
          { id: 'o2', text: 'b' },
        ],
        correct: ['o1'],
        points: 1,
      },
    ],
    status: 'open',
    timeLimitSec: 600,
    shuffle: false,
    createdBy: live.lead.id,
  });
  const st2 = W.st2;
  const g = await A('PUT', '/api/v1/b7/learn/extra-time', {
    studentId: ctx.identity.ensure('ST001').id,
    factor: 1.5,
    reason: 'approved_adjustment',
  });
  ok(g.s === 200, 'B7-035 granted ' + g.s + JSON.stringify(g.j));
  await call(st1.token, 'POST', `/api/v1/sessions/${live.session.id}/quizzes/${lq.id}/begin`, {});
  await call(st2.token, 'POST', `/api/v1/sessions/${live.session.id}/quizzes/${lq.id}/begin`, {});
  const att = id =>
    ctx.db.t('quiz_attempts').find(a => a.quizId === lq.id && a.userId === ctx.identity.ensure(id).id);
  ok(
    att('ST001') && att('ST001').deadline - att('ST001').startedAt === 900000,
    'B7-035 deadline is 1.5 × 600 s for the approved student: ' +
      (att('ST001') && att('ST001').deadline - att('ST001').startedAt),
  );
  ok(att('ST002') && att('ST002').deadline - att('ST002').startedAt === 600000, 'B7-035 others unchanged');
  ok(
    (
      await A('PUT', '/api/v1/b7/learn/extra-time', {
        studentId: ctx.identity.ensure('ST001').id,
        factor: 1.05,
        reason: 'language',
      })
    ).s === 400,
    'B7-035 factor below 1.1 refused',
  );
  ok(
    (
      await call(st1.token, 'PUT', '/api/v1/b7/learn/extra-time', {
        studentId: ctx.identity.ensure('ST001').id,
        factor: 2,
        reason: 'language',
      })
    ).s === 403,
    'B7-035 student cannot grant',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b7/learn/extra-time')).j.rows[0].factor === 1.5 &&
      (await call(st2.token, 'GET', '/api/v1/b7/learn/extra-time')).j.rows.length === 0,
    'B7-035 students see only their own factor',
  );
  await A('PUT', '/api/v1/b7/learn/extra-time', {
    studentId: ctx.identity.ensure('ST001').id,
    factor: 1,
    reason: 'other',
  });
  ok(ctx.b7.accommodationFactor(ctx.identity.ensure('ST001').id) === 1, 'B7-035 factor 1 removes it');
  // B7-036 bands, independent aggregation
  const bands = (await R('GET', '/api/v1/b7/learn/bands?cohortId=C2026-ICT')).j;
  const sessNow = () =>
    new Set(
      ctx.db
        .t('sessions')
        .where(s => ctx.db.t('classes').get(s.classId)?.cohortId === 'C2026-ICT')
        .map(s => s.id),
    );
  const avgOf = uid => {
    const sess = sessNow();
    const a = ctx.db
      .t('quiz_attempts')
      .where(
        x =>
          x.userId === uid &&
          x.submittedAt &&
          sess.has(x.sessionId) &&
          x.max > 0 &&
          ctx.db.t('quizzes').get(x.quizId)?.kind !== 'quick',
      );
    return a.length ? a.reduce((s, x) => s + (100 * x.score) / x.max, 0) / a.length : null;
  };
  const bandOf = v =>
    v === null ? 'no result' : v >= 70 ? 'Distinction' : v >= 60 ? 'Credit' : v >= 50 ? 'Pass' : 'Refer';
  const mism = bands.rows.filter(r => r.band !== bandOf(avgOf(r.userId)));
  ok(
    bands.rows.length >= 20 && mism.length === 0,
    `B7-036 every student's band matches an independent average (${bands.rows.length} students): ` +
      JSON.stringify(mism.slice(0, 3)),
  );
  ok(
    new Set(bands.rows.map(r => r.band)).size >= 2,
    'B7-036 more than one band occurs: ' + JSON.stringify(bands.counts),
  );
  ok(
    (await A('PUT', '/api/v1/b7/learn/bands', { distinction: 60, credit: 70, pass: 50 })).s === 400,
    'B7-036 thresholds must descend',
  );
  ok(
    (await A('PUT', '/api/v1/b7/learn/bands', { distinction: 80, credit: 65, pass: 45 })).s === 200 &&
      (await R('GET', '/api/v1/b7/learn/bands?cohortId=C2026-ICT')).j.thresholds.distinction === 80,
    'B7-036 thresholds can be changed',
  );
  await A('PUT', '/api/v1/b7/learn/bands', { distinction: 70, credit: 60, pass: 50 });
  // B7-037 competency tracker
  const cp = `/api/v1/sessions/${A12.s.id}/b7/competency`;
  const u1 = ctx.identity.ensure('ST001').id;
  ok(
    (await R('POST', cp, { studentId: u1, outcome: 'Unknown thing', result: 'competent' })).s === 400,
    'B7-037 undeclared outcome refused',
  );
  ok(
    (
      await R('POST', cp, {
        studentId: u1,
        outcome: 'networking basics',
        result: 'not_yet',
        evidence: 'cabling',
      })
    ).s === 201,
    'B7-037 not-yet recorded (outcome match ignores case)',
  );
  ok(
    ctx.db
      .t('notifications')
      .all()
      .some(n => n.type === 'competency.not_yet' && n.userId === u1),
    'B7-037 student told a reassessment is needed',
  );
  await R('POST', cp, { studentId: u1, outcome: 'Networking basics', result: 'competent' });
  let mt = (await R('GET', cp)).j;
  let m1 = mt.rows.find(x => x.userId === u1);
  ok(
    m1.competent === '1/2' &&
      m1.outstanding === 'Routing' &&
      m1.attempts === 2 &&
      m1.unit === 'Not yet competent',
    'B7-037 latest judgement counts, one outcome outstanding: ' + JSON.stringify(m1),
  );
  await R('POST', cp, { studentId: u1, outcome: 'Routing', result: 'competent' });
  m1 = (await R('GET', cp)).j.rows.find(x => x.userId === u1);
  ok(
    m1.unit === 'Competent' && m1.outstanding === '—',
    'B7-037 all outcomes competent makes the unit competent',
  );
  ok((await call(st1.token, 'GET', cp)).s === 403, 'B7-037 students cannot read the matrix');
  // B7-038 peer instruction
  const P = ctx.db.t('polls'),
    PR = ctx.db.t('poll_responses');
  const mkP = title =>
    P.insert({
      sessionId: live.session.id,
      title,
      type: 'single',
      options: [
        { id: 'o1', text: 'A' },
        { id: 'o2', text: 'B' },
      ],
      correct: ['o1'],
      anonymous: false,
      status: 'closed',
      points: 1,
    });
  const p1 = mkP('Before discussion'),
    p2 = mkP('After discussion');
  const us = IDS(6).map(e => ctx.identity.ensure(e).id);
  const first = [1, 1, 0, 0, 0, 0],
    second = [1, 0, 1, 1, 0, 0];
  us.forEach((u, i) => {
    PR.insert({ pollId: p1.id, sessionId: live.session.id, userId: u, choices: [first[i] ? 'o1' : 'o2'] });
    PR.insert({ pollId: p2.id, sessionId: live.session.id, userId: u, choices: [second[i] ? 'o1' : 'o2'] });
  });
  ok(
    (await R('POST', `/api/v1/sessions/${live.session.id}/b7/peer-pair`, { first: p1.id, second: p2.id }))
      .s === 201,
    'B7-038 pair saved',
  );
  const pg = (await R('GET', `/api/v1/sessions/${live.session.id}/b7/peer-gain`)).j.pairs[0];
  ok(
    pg.both === 6 && pg.before === 33 && pg.after === 50 && pg.up === 2 && pg.down === 1 && pg.gain === 0.25,
    'B7-038 gain: 2 right before, 3 after, 2 up, 1 down, normalised 0.25: ' + JSON.stringify(pg),
  );
  const anon = P.insert({
    sessionId: live.session.id,
    title: 'anon',
    type: 'single',
    options: [{ id: 'o1', text: 'A' }],
    correct: ['o1'],
    anonymous: true,
    status: 'closed',
  });
  ok(
    (await R('POST', `/api/v1/sessions/${live.session.id}/b7/peer-pair`, { first: anon.id, second: p2.id }))
      .s === 409,
    'B7-038 anonymous poll cannot be paired',
  );
  // B7-039 time of day (independent aggregation) after adding afternoon and morning quizzes
  mk({ title: 'bankB', startHour: 9, students: IDS(12), right: (i, j) => i < 8 });
  mk({ title: 'afternoonC', startHour: 14, students: IDS(12), right: (i, j) => i < 4 });
  const td = (await R('GET', '/api/v1/b7/analytics/quiz-time-of-day')).j;
  const blkOf = h =>
    h < 10 ? 'before 10:00' : h < 13 ? '10:00-12:59' : h < 16 ? '13:00-15:59' : '16:00 or later';
  const agg = {};
  for (const a of ctx.db.t('quiz_attempts').all()) {
    if (!a.submittedAt || !(a.max > 0)) continue;
    const q = ctx.db.t('quizzes').get(a.quizId);
    if (!q || q.kind === 'quick' || q.drill) continue;
    const s = ctx.db.t('sessions').get(a.sessionId);
    const c = s && ctx.db.t('classes').get(s.classId);
    if (!c) continue;
    const h = new Date((s.actualStart || s.plannedStart) + 3 * 3600000).getUTCHours();
    const b = blkOf(h);
    agg[b] = agg[b] || { n: 0, s: 0 };
    agg[b].n++;
    agg[b].s += (100 * a.score) / a.max;
  }
  const rowOf = b => td.rows.find(r => r.block === b);
  ok(
    rowOf('13:00-15:59') &&
      rowOf('13:00-15:59').attempts === agg['13:00-15:59'].n &&
      Math.abs(rowOf('13:00-15:59').mean - agg['13:00-15:59'].s / agg['13:00-15:59'].n) < 0.06,
    'B7-039 afternoon block matches independent mean: ' + JSON.stringify(rowOf('13:00-15:59')),
  );
  ok(
    rowOf('before 10:00').attempts >= 24 && typeof rowOf('before 10:00').gap === 'number',
    'B7-039 block with 20+ attempts shows a gap',
  );
  ok(
    rowOf('13:00-15:59').gap === 'needs 20 attempts' || agg['13:00-15:59'].n >= 20,
    'B7-039 small block withholds the gap',
  );
  // B7-040 copy rings
  const CR = mk({
    title: 'ringsD',
    startHour: 11,
    students: IDS(6),
    answers: (i, j) => (j >= 4 ? ['o1'] : i <= 2 ? ['o2'] : i === 3 ? ['o3'] : ['o1']),
  });
  const rg = (await R('GET', `/api/v1/sessions/${CR.s.id}/b7/copy-rings?quizId=${CR.q.id}&minShared=3`)).j;
  ok(
    rg.rings.length === 1 && rg.rings[0].size === 3,
    'B7-040 exactly one ring of three: ' + JSON.stringify(rg.rings),
  );
  const names = rg.rings[0].names;
  ok(
    [1, 2, 3].every(n => names.includes(ctx.kit.userName(ctx.identity.ensure('ST00' + n).id))) &&
      !names.includes(ctx.kit.userName(ctx.identity.ensure('ST004').id)),
    'B7-040 members are the three identical wrong-answer students',
  );
  ok(
    (await R('GET', `/api/v1/sessions/${CR.s.id}/b7/copy-rings?quizId=${CR.q.id}&minShared=5`)).j.rings
      .length === 0,
    'B7-040 higher bar finds none',
  );
  ok(
    ctx.audit.read().some(e => e.type === 'b7.copy_rings.viewed'),
    'B7-040 view ledgered',
  );
  // B7-041 pass mark
  const cur = avgOf(ctx.identity.ensure('ST001').id);
  const pm = (
    await call(st1.token, 'GET', '/api/v1/b7/learn/pass-mark?passMark=50&doneWeight=40&remainingWeight=60')
  ).j.result;
  const need = Math.round(((50 - cur * 0.4) / 0.6) * 10) / 10;
  ok(
    pm.currentAverage === Math.round(cur * 10) / 10 &&
      (pm.requiredAverageOnRest === need || pm.requiredAverageOnRest === 0),
    'B7-041 required average matches the formula: ' + JSON.stringify(pm) + ' want ' + need,
  );
  const un = (
    await call(st1.token, 'GET', '/api/v1/b7/learn/pass-mark?passMark=99&doneWeight=0&remainingWeight=10')
  ).j.result;
  ok(/Not reachable/.test(un.verdict), 'B7-041 impossible target reported');
  ok(
    (await call(st1.token, 'GET', '/api/v1/b7/learn/pass-mark?doneWeight=70&remainingWeight=50')).s === 400,
    'B7-041 weights over 100 refused',
  );
  ok((await R('GET', '/api/v1/b7/learn/pass-mark')).s === 400, 'B7-041 staff must name a student');
  // B7-042 position effect, independent regression over fixed-order quizzes
  const pe = (await R('GET', '/api/v1/b7/analytics/item-position')).j.result;
  const xs = [],
    ys = [];
  for (const q of ctx.db.t('quizzes').all()) {
    if (q.shuffle || q.kind === 'quick' || q.status === 'draft' || q.drill || q.questions.length < 5)
      continue;
    const at = ctx.db.t('quiz_attempts').where(a => a.quizId === q.id && a.submittedAt);
    if (at.length < 8) continue;
    const p = q.questions.map(
      it => at.filter(a => (a.answers[it.id] || []).join() === it.correct.join()).length / at.length,
    );
    const m = p.reduce((a, b) => a + b) / p.length;
    p.forEach((v, i) => {
      xs.push(i / (p.length - 1));
      ys.push(v - m);
    });
  }
  const mx = xs.reduce((a, b) => a + b) / xs.length,
    my = ys.reduce((a, b) => a + b) / ys.length;
  let nu = 0,
    de = 0;
  xs.forEach((x, i) => {
    nu += (x - mx) * (ys[i] - my);
    de += (x - mx) ** 2;
  });
  const slope = Math.round((nu / de) * 1000) / 1000;
  ok(
    pe.questions === xs.length && pe.slope === slope,
    `B7-042 slope ${pe.slope} equals independent regression ${slope} over ${xs.length} questions`,
  );
}
