import { makeLive } from '../lib/seed.js';
export default async function (T, W) {
  const { ctx, call, ok } = T;
  const { tr, st1, st2, U } = W;
  const live = makeLive(ctx, ['ST001', 'ST002', 'ST003', 'ST004']);
  const sid = live.session.id;
  const [a, b, c, d] = ['ST001', 'ST002', 'ST003', 'ST004'].map(x => U(x).id);
  const chat = (uid, n) => {
    for (let i = 0; i < n; i++)
      ctx.db
        .t('chat')
        .insert({ sessionId: sid, userId: uid, text: 'msg ' + i, kind: 'public', at: Date.now() });
  };
  chat(a, 5);
  chat(b, 20);
  ctx.db.t('questions').insert({
    sessionId: sid,
    userId: a,
    text: 'q1 q1 q1',
    status: 'open',
    votes: [],
    createdAt: Date.now(),
  });
  ctx.db.t('questions').insert({
    sessionId: sid,
    userId: a,
    text: 'q2 q2 q2',
    status: 'open',
    votes: [],
    createdAt: Date.now(),
  });
  const tok = await T.login('ST001');
  const tokB = await T.login('ST002');
  let r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/engagement`);
  const by = Object.fromEntries(r.j.scores.map(x => [x.userId, x]));
  ok(by[a].score === 35, 'A: chat 5/5 cap=20 + questions 2/2 cap=15 = 35, got ' + by[a].score);
  ok(by[b].score === 20, 'B: 20 chats capped at 20, got ' + by[b].score);
  ok(by[c].score === 0 && by[d].score === 0, 'quiet students score 0 (not negative)');
  ok(r.j.scores[0].userId === a, 'sorted by score desc');
  r = await call(tok.token, 'GET', `/api/v1/sessions/${sid}/engagement`);
  ok(r.j.scores.length === 1 && r.j.scores[0].userId === a, 'student sees only own score');
  r = await call(tokB.token, 'GET', `/api/v1/sessions/${sid}/engagement`);
  ok(r.j.scores.length === 1 && r.j.scores[0].userId === b, 'other student sees only theirs');
  // participation equity: gini of presence-only participants
  for (const u of [a, b, c, d])
    ctx.db.t('attendance').insert({
      sessionId: sid,
      userId: u,
      computed: {},
      technicalStatus: 'present',
      officialStatus: 'present',
      state: 'final',
    });
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/participation-equity`);
  ok(
    r.j.presentStudents === 4 && r.j.participated === 2 && r.j.silent === 2,
    'equity counts 4 present / 2 participated / 2 silent: ' + JSON.stringify(r.j),
  );
  ok(r.j.gini > 0 && r.j.gini <= 1, 'gini in (0,1]');
  r = await call(st1.token, 'GET', `/api/v1/sessions/${sid}/participation-equity`);
  ok(r.s === 403, 'student cannot see class equity');
  // pairs: 4 students → 2 pairs; odd 3 → one triple
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/pairs`, {});
  const all = r.j.pairs.flatMap(p => p.members);
  ok(
    r.s === 200 &&
      new Set(all).size === all.length &&
      all.length >= 4 &&
      r.j.pairs.every(p => p.members.length === 2 || p.members.length === 3),
    'pairs partition students without duplicates: ' + JSON.stringify(r.j.pairs.map(p => p.members.length)),
  );
  // cold call: weights favour never-called, same seed note, student cannot
  r = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/cold-call`, {});
  ok(r.s === 200 && r.j.picked.length === 1 && /Seed/.test(r.j.seedNote), 'cold-call picks one with seed');
  r = await call(st1.token, 'POST', `/api/v1/sessions/${sid}/cold-call`, {});
  ok(r.s === 403, 'student cannot cold-call');
  const firsts = new Set();
  for (let i = 0; i < 12; i++) {
    const x = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/cold-call`, {});
    firsts.add(x.j.picked[0].userId);
  }
  ok(firsts.size >= 2, 'cold-call varies across draws (' + firsts.size + ' distinct)');
  // pace: votes via db-free API cannot be injected cheaply; just structure
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/pace`);
  ok(typeof r.j.advice === 'string' && r.j.students === 4, 'pace structure');
  // question clusters: two near-duplicate questions cluster together
  ctx.db.t('questions').insert({
    sessionId: sid,
    userId: b,
    text: 'q1 q1 q1',
    status: 'open',
    votes: [],
    createdAt: Date.now(),
  });
  ctx.db.t('questions').insert({
    sessionId: sid,
    userId: c,
    text: 'completely different network topic',
    status: 'open',
    votes: [],
    createdAt: Date.now(),
  });
  r = await call(tr.token, 'GET', `/api/v1/sessions/${sid}/questions/clusters`);
  ok(r.s === 200 && Array.isArray(r.j.clusters), 'clusters 200: ' + r.s + JSON.stringify(r.j).slice(0, 200));
  if (r.s !== 200) return;
  const dup = r.j.clusters.find(x => (x.count || x.items?.length || x.questions?.length) >= 2);
  ok(dup, 'near-identical questions cluster: ' + JSON.stringify(r.j.clusters).slice(0, 200));
  // leaderboard: only opted-in students ranked; own points always returned
  const lb = '/api/v1/b3/engagement/leaderboard?cohortId=C2026-ICT';
  const nm = ctx.kit.userName(U('ST002').id);
  const pts = t => +/Your points: (\d+)/.exec(t)[1];
  r = await call(st2.token, 'GET', lb);
  ok(
    r.s === 200 && !r.j.board.some(x => x.name === nm) && /not shown/.test(r.j.mine),
    'not ranked before opt-in',
  );
  const p0 = pts(r.j.mine);
  ok(p0 > 0, 'own points visible while hidden: ' + p0);
  await call(st2.token, 'POST', '/api/v1/b3/engagement/leaderboard/optin', { in: true });
  r = await call(st2.token, 'GET', lb);
  const me = r.j.board.find(x => x.name === nm);
  ok(me && me.points === p0 && pts(r.j.mine) === p0, 'ranked after opt-in with same points as private view');
  ok(
    r.j.board.every((x, i) => i === 0 || r.j.board[i - 1].points >= x.points),
    'board sorted by points',
  );
  await call(st2.token, 'POST', '/api/v1/b3/engagement/leaderboard/optin', { in: false });
  r = await call(st2.token, 'GET', lb);
  ok(!r.j.board.some(x => x.name === nm), 'removed after opt-out');
}
