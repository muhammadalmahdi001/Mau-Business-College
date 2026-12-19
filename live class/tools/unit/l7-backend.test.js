import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';

const rubric = {
  title: 'Practical: database design',
  criteria: [
    {
      name: 'Tables',
      levels: [
        { label: 'Missing', points: 0 },
        { label: 'Partly', points: 2 },
        { label: 'Complete', points: 4 },
      ],
    },
    {
      name: 'Keys',
      levels: [
        { label: 'None', points: 0 },
        { label: 'Correct', points: 3 },
      ],
    },
  ],
};

test('L7-001 rubrics: build, score, summarise, release', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const S = '/api/v1/sessions/' + live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      s1 = tokenFor(ctx, 'ST001');
    assert.equal((await call(s1, 'POST', S + '/l7/rubrics', rubric)).s, 403);
    const c = await call(tr, 'POST', S + '/l7/rubrics', rubric);
    assert.equal(c.s, 201);
    assert.equal(c.j.rubric.max, 7);
    const rid = c.j.rubric.id;
    assert.equal(
      (
        await call(tr, 'POST', S + '/l7/rubrics', {
          title: 'x',
          criteria: [{ name: 'a', levels: [{ label: 'one', points: 1 }] }],
        })
      ).s,
      400,
    );
    const uid = (await call(tr, 'GET', S + '/roster')).j.roster.find(m => m.externalId === 'ST001').userId;
    assert.equal(
      (await call(tr, 'PUT', `${S}/l7/rubrics/${rid}/scores/${uid}`, { scores: { c1: 3, c2: 3 } })).s,
      400,
      'points must be a level',
    );
    const ok = await call(tr, 'PUT', `${S}/l7/rubrics/${rid}/scores/${uid}`, {
      scores: { c1: 4, c2: 3 },
      comment: 'Good',
    });
    assert.equal(ok.j.total, 7);
    assert.equal(ok.j.pct, 100);
    const m = (await call(tr, 'GET', `${S}/l7/rubrics/${rid}/scores`)).j;
    assert.equal(m.summary.scored, 1);
    assert.equal(m.summary.students, 2);
    assert.equal(m.byCriterion[0].average, 4);
    assert.equal(
      (await call(s1, 'GET', S + '/l7/rubrics/mine')).j.rubrics.length,
      0,
      'hidden until released',
    );
    await call(tr, 'POST', `${S}/l7/rubrics/${rid}/release`, { released: true });
    const mine = (await call(s1, 'GET', S + '/l7/rubrics/mine')).j.rubrics[0];
    assert.equal(mine.total, 7);
    assert.equal(mine.comment, 'Good');
    assert.equal((await call(tr, 'DELETE', `${S}/l7/rubrics/${rid}`)).s, 200);
  });
});

test('L7-002 class notes: learners edit, stale save refused, lock, restore', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const S = '/api/v1/sessions/' + live.session.id;
    const tr = tokenFor(ctx, 'TR001'),
      s1 = tokenFor(ctx, 'ST001'),
      s2 = tokenFor(ctx, 'ST002');
    const p = (await call(tr, 'POST', S + '/l7/notes', { title: 'Minutes' })).j.page;
    const base = `${S}/l7/notes/${p.id}`;
    assert.equal((await call(s1, 'PUT', base, { text: 'We covered keys', version: 1 })).j.version, 2);
    const stale = await call(s2, 'PUT', base, { text: 'Mine', version: 1 });
    assert.equal(stale.s, 409);
    assert.equal(stale.j.text, 'We covered keys');
    assert.equal((await call(s2, 'PUT', base, { text: 'We covered keys and joins', version: 2 })).s, 200);
    await call(tr, 'PATCH', base, { locked: true });
    assert.equal((await call(s1, 'PUT', base, { text: 'x', version: 3 })).s, 423);
    assert.equal((await call(s1, 'GET', S + '/l7/notes')).j.pages[0].canEdit, false);
    await call(tr, 'PATCH', base, { locked: false });
    assert.equal((await call(tr, 'POST', base + '/restore', { version: 1 })).s, 200);
    const h = (await call(tr, 'GET', base + '/history')).j.versions;
    assert.ok(h.length >= 2);
    assert.equal((await call(tr, 'GET', base + '/contributors')).j.contributors.length >= 2, true);
    for (let i = 0; i < 2; i++) await call(tr, 'POST', S + '/l7/notes', { title: 'P' + i });
    assert.equal((await call(tr, 'POST', S + '/l7/notes', { title: 'four' })).s, 409);
  });
});

test('L7-003 office hours: book, full, cancel, attendance', async () => {
  await withServer(async (ctx, call) => {
    makeLive(ctx, ['ST001', 'ST002']);
    const tr = tokenFor(ctx, 'TR001'),
      s1 = tokenFor(ctx, 'ST001'),
      s2 = tokenFor(ctx, 'ST002');
    const at = Date.now() + 3600000;
    assert.equal(
      (
        await call(s1, 'POST', '/api/v1/l7/office-hours', {
          startsAt: at,
          minutes: 30,
          capacity: 1,
          mode: 'online',
        })
      ).s,
      403,
    );
    const slot = (
      await call(tr, 'POST', '/api/v1/l7/office-hours', {
        startsAt: at,
        minutes: 30,
        capacity: 1,
        mode: 'online',
        topic: 'SQL help',
      })
    ).j.slot;
    assert.equal(
      (
        await call(tr, 'POST', '/api/v1/l7/office-hours', {
          startsAt: at + 600000,
          minutes: 30,
          capacity: 1,
          mode: 'online',
        })
      ).s,
      409,
      'overlap',
    );
    assert.equal(
      (await call(s1, 'POST', `/api/v1/l7/office-hours/${slot.id}/book`, { note: 'joins' })).j.slot.left,
      0,
    );
    assert.equal((await call(s2, 'POST', `/api/v1/l7/office-hours/${slot.id}/book`, {})).s, 409, 'full');
    assert.equal((await call(s1, 'GET', '/api/v1/l7/office-hours/mine')).j.bookings.length, 1);
    assert.equal(
      (await call(tr, 'GET', `/api/v1/l7/office-hours/${slot.id}/bookings`)).j.bookings[0].note,
      'joins',
    );
    assert.equal(
      (await call(tr, 'POST', `/api/v1/l7/office-hours/${slot.id}/bookings/x/attended`, { attended: true }))
        .s,
      409,
      'not started',
    );
    assert.equal((await call(s1, 'DELETE', `/api/v1/l7/office-hours/${slot.id}/book`)).s, 200);
    assert.equal((await call(s2, 'POST', `/api/v1/l7/office-hours/${slot.id}/book`, {})).s, 200);
    await call(tr, 'DELETE', `/api/v1/l7/office-hours/${slot.id}`);
    assert.equal((await call(s2, 'GET', '/api/v1/l7/office-hours')).j.slots.length, 0);
  });
});

test('L7-004 templates: save from one class, apply to another without duplicating', async () => {
  await withServer(async (ctx, call) => {
    const a = makeLive(ctx, ['ST001']);
    const A = '/api/v1/sessions/' + a.session.id;
    const tr = tokenFor(ctx, 'TR001');
    await call(tr, 'PUT', A + '/agenda', {
      items: [
        { title: 'Recap', minutes: 5 },
        { title: 'Joins', minutes: 20 },
      ],
    });
    await call(tr, 'POST', A + '/polls', {
      title: 'Which is a join?',
      type: 'single',
      options: ['INNER', 'PRINT'],
      correct: ['o1'],
      points: 1,
    });
    assert.equal(
      (
        await call(tr, 'POST', A + '/l7/templates', {
          title: 'Joins lesson',
          includeAgenda: false,
          includePolls: false,
        })
      ).s,
      409,
    );
    const t = (await call(tr, 'POST', A + '/l7/templates', { title: 'Joins lesson' })).j.template;
    assert.equal(t.polls[0].correct[0], 'INNER');
    assert.equal(t.agenda.length, 2);
    const b = makeLive(ctx, ['ST001']);
    const B = '/api/v1/sessions/' + b.session.id;
    const r1 = await call(tr, 'POST', `${B}/l7/templates/${t.id}/apply`, {});
    assert.equal(r1.j.agendaItemsAdded, 2);
    assert.equal(r1.j.pollsCreated, 1);
    const r2 = await call(tr, 'POST', `${B}/l7/templates/${t.id}/apply`, {});
    assert.equal(r2.j.agendaItemsAdded, 0);
    const polls = (await call(tr, 'GET', B + '/polls')).j;
    assert.ok(JSON.stringify(polls).includes('Which is a join?'));
    assert.equal((await call(tr, 'GET', '/api/v1/l7/templates')).j.templates[0].uses, 2);
  });
});

test('L7-005 xAPI: attendance, poll answers and quiz results become valid statements', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const S = '/api/v1/sessions/' + live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const p = (
      await call(tr, 'POST', S + '/polls', {
        title: 'Quick check',
        type: 'single',
        options: ['a', 'b'],
        correct: ['o1'],
        points: 1,
      })
    ).j.poll;
    await call(tr, 'POST', `${S}/polls/${p.id}/open`, {});
    await call(tokenFor(ctx, 'ST001'), 'POST', `${S}/polls/${p.id}/submit`, { choices: ['o1'] });
    const x = (await call(tr, 'GET', S + '/l7/xapi')).j;
    assert.equal(x.counts.answered, 1);
    for (const s of x.statements) {
      assert.ok(
        s.actor.account.name &&
          s.verb.id.startsWith('http://adlnet.gov/expapi/verbs/') &&
          s.object.id &&
          !Number.isNaN(Date.parse(s.timestamp)),
      );
    }
    assert.equal((await call(tokenFor(ctx, 'ST001'), 'GET', S + '/l7/xapi')).s, 403);
  });
});

test('L7-006 leave: a booked leave can be cancelled by its owner only', async () => {
  await withServer(async (ctx, call) => {
    makeLive(ctx, ['ST001']);
    const tr = tokenFor(ctx, 'TR001'),
      adm = tokenFor(ctx, 'ADM001'),
      st = tokenFor(ctx, 'ST001');
    const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const id = (
      await call(tr, 'POST', '/api/v1/b7/trainer/leave', { from: day(2), to: day(4), kind: 'annual' })
    ).j.leave.id;
    assert.equal((await call(st, 'DELETE', '/api/v1/b7/trainer/leave/' + id)).s, 403);
    assert.equal((await call(tr, 'DELETE', '/api/v1/b7/trainer/leave/nope')).s, 404);
    assert.equal((await call(tr, 'DELETE', '/api/v1/b7/trainer/leave/' + id)).j.ok, true);
    assert.equal((await call(tr, 'GET', '/api/v1/b7/trainer/leave')).j.rows.length, 0);
    assert.equal((await call(adm, 'DELETE', '/api/v1/b7/trainer/leave/' + id)).j.already, true);
  });
});

test('L7-007 releases: scheduled releases are listed and cancelling shows in the list', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001']);
    const S = '/api/v1/sessions/' + live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const pdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
    );
    const mid = (
      await call(tr, 'POST', S + '/materials', pdf, {
        'x-file-name': 'a.pdf',
        'content-type': 'application/octet-stream',
      })
    ).j.material.id;
    assert.equal((await call(tr, 'GET', S + '/b7/material-releases')).j.rows.length, 0);
    await call(tr, 'POST', `${S}/b7/materials/${mid}/schedule`, { inMinutes: 30 });
    const a = (await call(tr, 'GET', S + '/b7/material-releases')).j;
    assert.equal(a.waiting, 1);
    assert.equal(a.rows[0].title, 'a.pdf');
    await call(tr, 'DELETE', `${S}/b7/materials/${mid}/schedule`);
    assert.equal((await call(tr, 'GET', S + '/b7/material-releases')).j.rows[0].state, 'cancelled');
    assert.equal((await call(tokenFor(ctx, 'ST001'), 'GET', S + '/b7/material-releases')).s, 403);
  });
});

test('L7-008 tenants: people move by number; unknown numbers are named; trainers cannot', async () => {
  await withServer(async (ctx, call) => {
    makeLive(ctx, ['ST001', 'ST002']);
    const adm = tokenFor(ctx, 'ADM001'),
      tr = tokenFor(ctx, 'TR001');
    await call(adm, 'POST', '/api/v1/b12/tenants', { id: 'nakuru', name: 'Nakuru campus' });
    assert.equal(
      (await call(tr, 'POST', '/api/v1/b12/tenants/nakuru/members-by-number', { numbers: ['ST001'] })).s,
      403,
    );
    const r = (
      await call(adm, 'POST', '/api/v1/b12/tenants/nakuru/members-by-number', {
        numbers: ['st001', 'ST002', 'NOPE9', 'ST001'],
      })
    ).j;
    assert.deepEqual(r.moved.sort(), ['ST002', 'st001']);
    assert.deepEqual(r.notFound, ['NOPE9']);
    assert.equal(
      (await call(adm, 'POST', '/api/v1/b12/tenants/nakuru/members-by-number', { numbers: ['ST001'] })).j
        .alreadyThere.length,
      1,
    );
    assert.equal(
      (await call(adm, 'GET', '/api/v1/b12/tenants')).j.tenants.find(t => t.id === 'nakuru').users,
      2,
    );
  });
});

test('L7-009 templates: live wording and its placeholders are listed for administrators only', async () => {
  await withServer(async (ctx, call) => {
    makeLive(ctx, ['ST001']);
    const adm = tokenFor(ctx, 'ADM001');
    const r = await call(adm, 'GET', '/api/v1/b7/comms/templates');
    assert.equal(r.s, 200);
    assert.ok(Array.isArray(r.j.rows));
    assert.equal((await call(tokenFor(ctx, 'TR001'), 'GET', '/api/v1/b7/comms/templates')).s, 403);
    const kv = ctx.db.t('kv');
    const rec = {
      v: {
        'session.reminder': {
          v: 2,
          title: 'Class {{title}} soon',
          body: 'Starts in {{minutes}} minutes in {{room}}',
        },
      },
    };
    kv.get('templates') ? kv.update('templates', rec) : kv.insert({ id: 'templates', ...rec });
    const x = (await call(adm, 'GET', '/api/v1/b7/comms/templates')).j.rows[0];
    assert.equal(x.type, 'session.reminder');
    assert.deepEqual(x.placeholders.sort(), ['minutes', 'room', 'title']);
    assert.equal(x.version, 2);
  });
});

test('L7-010 answer key: staff see options, the right ones and how many chose each; learners cannot', async () => {
  await withServer(async (ctx, call) => {
    const st = ['ST001', 'ST002', 'ST003'];
    const live = makeLive(ctx, st);
    const S = '/api/v1/sessions/' + live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const qid = (
      await call(tr, 'POST', S + '/quizzes', {
        title: 'Keys',
        questions: [{ text: 'Pick one?', options: ['x', 'y'], correct: ['o1'], points: 1 }],
      })
    ).j.quiz.id;
    await call(tr, 'POST', `${S}/quizzes/${qid}/open`, {});
    for (const [i, s] of st.entries()) {
      const t = tokenFor(ctx, s);
      await call(t, 'POST', `${S}/quizzes/${qid}/begin`, {});
      await call(t, 'POST', `${S}/quizzes/${qid}/submit`, { answers: { q1: [i ? 'o2' : 'o1'] } });
    }
    const k = (await call(tr, 'GET', `${S}/l7/quizzes/${qid}/key`)).j;
    assert.equal(k.quiz.attempts, 3);
    const o = k.questions[0].options;
    assert.deepEqual(
      o.map(x => [x.correct, x.chosen]),
      [
        [true, 1],
        [false, 2],
      ],
    );
    assert.equal((await call(tokenFor(ctx, 'ST001'), 'GET', `${S}/l7/quizzes/${qid}/key`)).s, 403);
    assert.equal((await call(tr, 'GET', `${S}/l7/quizzes/nope/key`)).s, 404);
  });
});

test('L7-011 peer review: rotation assigns others, scores are validated, feedback is anonymous and only after release', async () => {
  await withServer(async (ctx, call) => {
    const st = ['ST001', 'ST002', 'ST003', 'ST004'];
    const live = makeLive(ctx, st);
    const S = '/api/v1/sessions/' + live.session.id;
    const tr = tokenFor(ctx, 'TR001');
    const a = (
      await call(tr, 'POST', S + '/l7/peer', {
        title: 'Explain a join',
        prompt: 'In your own words, explain an inner join.',
        criteria: ['Accuracy', 'Clarity'],
        reviewsEach: 2,
      })
    ).j.activity;
    const P = `${S}/l7/peer/${a.id}`;
    assert.equal(
      (
        await call(tokenFor(ctx, 'ST001'), 'POST', S + '/l7/peer', {
          title: 'x',
          prompt: 'xxxxxx',
          criteria: ['a'],
        })
      ).s,
      403,
    );
    for (const s of st.slice(0, 2))
      await call(tokenFor(ctx, s), 'POST', P + '/submit', { text: 'A join combines rows from two tables.' });
    assert.equal((await call(tr, 'POST', P + '/start-review', {})).s, 409, 'needs three');
    for (const s of st.slice(2))
      await call(tokenFor(ctx, s), 'POST', P + '/submit', { text: 'It matches rows by a shared key.' });
    assert.equal(
      (await call(tokenFor(ctx, 'ST001'), 'POST', P + '/submit', { text: 'Edited: matches rows by key.' })).j
        .replaced,
      true,
    );
    const start = (await call(tr, 'POST', P + '/start-review', {})).j;
    assert.equal(start.assigned, 8);
    assert.equal(
      (await call(tokenFor(ctx, 'ST001'), 'POST', P + '/submit', { text: 'too late edit' })).s,
      409,
    );
    let mine = (await call(tokenFor(ctx, 'ST001'), 'GET', P + '/mine')).j;
    assert.equal(mine.toReview.length, 2);
    assert.ok(!mine.toReview.some(x => /Edited: matches/.test(x.text)), 'never your own work');
    const rid = mine.toReview[0].id;
    assert.equal(
      (await call(tokenFor(ctx, 'ST001'), 'POST', `${P}/review/${rid}`, { scores: { c1: 5, c2: 2 } })).s,
      400,
    );
    assert.equal(
      (await call(tokenFor(ctx, 'ST002'), 'POST', `${P}/review/${rid}`, { scores: { c1: 3, c2: 2 } })).s,
      404,
      'only the assigned reviewer',
    );
    for (const s of st) {
      const m = (await call(tokenFor(ctx, s), 'GET', P + '/mine')).j;
      for (const x of m.toReview)
        await call(tokenFor(ctx, s), 'POST', `${P}/review/${x.id}`, {
          scores: { c1: 3, c2: 4 },
          comment: 'Clear',
        });
    }
    assert.equal((await call(tokenFor(ctx, 'ST001'), 'GET', P + '/feedback')).j.released, false);
    const o = (await call(tr, 'GET', P + '/overview')).j;
    assert.equal(o.reviewsDone, 8);
    assert.equal(o.rows[0].average, 3.5);
    assert.equal((await call(tr, 'POST', P + '/release', {})).j.unfinishedReviews, 0);
    const f = (await call(tokenFor(ctx, 'ST001'), 'GET', P + '/feedback')).j;
    assert.equal(f.reviews.length, 2);
    assert.equal(f.average, 3.5);
    assert.ok(!JSON.stringify(f).includes('userId') && f.reviews.every(x => /^Reviewer \d$/.test(x.label)));
  });
});
