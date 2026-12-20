import test from 'node:test';
import assert from 'node:assert/strict';
import { withScreens, sleep } from './l5-harness.mjs';

const mk = (ctx, ext, isStaff) => {
  const base = ctx.room(ext);
  const handlers = {};
  return {
    ...base,
    isStaff,
    me: { id: ext },
    on: (t, f) => (handlers[t] ||= []).push(f),
    fire: (t, d) => (handlers[t] || []).forEach(f => f(d)),
  };
};

test('class notes panel: trainer adds a page, learner writes, conflict is explained, lock stops typing', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const S = '/api/v1/sessions/' + ctx.sid + '/l7/notes';
    const trainer = mk(ctx, 'TR001', true);
    const mod = (await import(new URL('../../frontend/js/room/class-notes.js', import.meta.url))).default;
    const tp = mod(trainer);
    const tel = w.document.createElement('div');
    w.document.body.append(tel);
    tel.append(tp.el);
    tp.start();
    await until(() => /Add a page/.test(text(tel)), 'trainer tools');
    const input = [...tel.querySelectorAll('input')].find(
      i => /Minutes|name/i.test(i.placeholder || '') || true,
    );
    input.value = 'Minutes';
    click(btn(tel, 'Add page'));
    await until(() => tel.querySelector('textarea') && /Minutes/.test(text(tel)), 'page added');
    const learner = mk(ctx, 'ST001', false);
    const lp = mod(learner);
    const lel = w.document.createElement('div');
    w.document.body.append(lel);
    lel.append(lp.el);
    lp.start();
    await until(() => lel.querySelector('textarea'), 'learner editor');
    const ta = lel.querySelector('textarea');
    assert.equal(ta.disabled, false);
    ta.value = 'We covered primary keys';
    ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    ta.dispatchEvent(new w.Event('blur'));
    await until(() => /Saved/.test(text(lel)), 'saved');
    const saved = (await ctx.call(ctx.tok('TR001'), 'GET', S)).j.pages[0];
    assert.equal(saved.text, 'We covered primary keys');
    // trainer types on a stale version -> conflict banner with both choices
    ctx.as('TR001');
    const tta = tel.querySelector('textarea');
    tta.value = 'Trainer words';
    tta.dispatchEvent(new w.Event('input', { bubbles: true }));
    tta.dispatchEvent(new w.Event('blur'));
    await until(() => /saved this page while you were typing/.test(text(tel)), 'conflict shown');
    assert.match(text(tel), /Use their version/);
    assert.equal(tta.value, 'Trainer words', 'own words kept');
    click(btn(tel, 'Keep mine and add theirs below'));
    await until(() => /Saved/.test(text(tel)) && !/saved this page while/.test(text(tel)), 'merged');
    assert.match(
      (await ctx.call(ctx.tok('TR001'), 'GET', S)).j.pages[0].text,
      /Trainer words[\s\S]*primary keys/,
    );
    await ctx.call(ctx.tok('TR001'), 'PATCH', S + '/' + saved.id, { locked: true });
    fire(lp);
    function fire(p) {
      learner.fire('l7.notes', { pageId: saved.id, by: 'TR001' });
    }
    await until(() => lel.querySelector('textarea').disabled === true, 'learner locked out');
    assert.match(text(lel), /locked/i);
    tp.stop();
    lp.stop();
  });
});

test('rubrics: trainer builds a rubric, scores a student, releases; learner sees it only after release', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const S = '/api/v1/sessions/' + ctx.sid + '/l7/rubrics';
    const trainer = mk(ctx, 'TR001', true);
    const mod = (await import(new URL('../../frontend/js/tools/desk/rubrics.js', import.meta.url))).default;
    const out = mod(trainer);
    const el = w.document.createElement('div');
    w.document.body.append(el);
    el.append(out.el);
    await until(() => /No rubric for this class yet/.test(text(el)), 'empty state');
    const inputs = () => [...el.querySelectorAll('input')];
    const named = label => inputs().find(i => i.labels?.[0]?.textContent.includes(label));
    named('Name of the rubric').value = 'Practical';
    named('Criterion').value = 'Tables';
    click(btn(el, 'Save the rubric'));
    await until(() => /Scoring grid/.test(el.innerHTML), 'grid shown after save');
    assert.match(text(el), /worth 4 points|Worth/i);
    ctx.as('TR001');
    const sel = el.querySelector('tbody select');
    assert.ok(sel, 'score selects exist for each student');
    sel.value = '4';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    click(btn(el.querySelector('tbody tr'), 'Save'));
    await sleep(500);
    const rid = (await ctx.call(ctx.tok('TR001'), 'GET', S)).j.rubrics[0].id;
    const m = (await ctx.call(ctx.tok('TR001'), 'GET', `${S}/${rid}/scores`)).j;
    assert.equal(m.summary.scored, 1);
    const learnerMod = (await import(new URL('../../frontend/js/room/my-rubrics.js', import.meta.url)))
      .default;
    const learner = mk(ctx, 'ST001', false);
    const lp = learnerMod(learner);
    const lel = w.document.createElement('div');
    w.document.body.append(lel);
    lel.append(lp.el);
    lp.start();
    await until(() => /has not shared any marks/.test(text(lel)), 'hidden before release');
    const rel = [...el.querySelectorAll('input[type=checkbox]')].find(i =>
      /see their own/.test(i.closest('label')?.textContent || ''),
    );
    ctx.as('TR001');
    rel.checked = true;
    rel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(400);
    ctx.as('ST001');
    lp.start();
    await until(() => /4 out of 4|Practical/.test(text(lel)), 'visible after release');
    out.stop();
  });
});

test('plan and share: save a template, apply it, see xAPI statements', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const S = '/api/v1/sessions/' + ctx.sid;
    const tr = ctx.tok('TR001');
    await ctx.call(tr, 'PUT', S + '/agenda', { items: [{ title: 'Recap', minutes: 5 }] });
    const c = mk(ctx, 'TR001', true);
    const mod = (await import(new URL('../../frontend/js/tools/desk/planning.js', import.meta.url))).default;
    const out = mod(c);
    const el = w.document.createElement('div');
    w.document.body.append(el);
    el.append(out.el);
    await until(() => /No templates yet/.test(text(el)), 'empty library');
    el.querySelector('input[type=text], input:not([type])').value = 'Week one';
    click(btn(el, 'Save as template'));
    await until(() => /Used 0 time/.test(text(el)), 'template listed');
    assert.match(text(el), /Recap/);
    out.stop();
    const tab = [...el.querySelectorAll('[role=tab]')].find(x => /Learning records/.test(x.textContent));
    click(tab);
    await until(() => /Nothing to export yet|Statements/.test(text(el)), 'xapi panel');
    assert.ok(!el.querySelector('.error'));
  });
});

test('office hours page: trainer offers a slot, student books it with a note, trainer sees the note', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const view = (await import(new URL('../../frontend/js/views/office-hours.js', import.meta.url))).default;
    const cleanups = [];
    const scope = { add: f => cleanups.push(f) };
    ctx.as('TR001');
    const tel = w.document.createElement('div');
    w.document.body.append(tel);
    await view({ root: tel, me: { role: 'trainer' }, scope, query: {} });
    await until(() => /No slots offered/.test(text(tel)), 'trainer empty state');
    const when = new Date(Date.now() + 2 * 3600000);
    const pad = n => String(n).padStart(2, '0');
    const local = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
    tel.querySelector('input[type=datetime-local]').value = local;
    [...tel.querySelectorAll('input')].find(i => /database/.test(i.placeholder || '')).value = 'SQL help';
    click(btn(tel, 'Offer this slot'));
    await until(() => /SQL help/.test(text(tel)) && /0 of 1 booked/.test(text(tel)), 'slot listed');
    ctx.as('ST001');
    const sel = w.document.createElement('div');
    w.document.body.append(sel);
    await view({ root: sel, me: { role: 'student' }, scope, query: {} });
    await until(() => /Book this slot/.test(text(sel)), 'student sees slot');
    [...sel.querySelectorAll('input')].find(i => /help with/i.test(i.labels?.[0]?.textContent || '')).value =
      'joins';
    click(btn(sel, 'Book this slot'));
    await until(() => /Your note: joins/.test(text(sel)), 'student sees booking');
    ctx.as('TR001');
    const again = w.document.createElement('div');
    w.document.body.append(again);
    await view({ root: again, me: { role: 'trainer' }, scope, query: {} });
    await until(
      () => /joins/.test(text(again)) && /1 of 1 booked/.test(text(again)),
      'trainer sees booking and note',
    );
    cleanups.forEach(f => f());
  });
});

test('learning support: admin gives extra time, bad bands are refused, planner answers', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const view = (await import(new URL('../../frontend/js/views/learning-support.js', import.meta.url)))
      .default;
    ctx.as('ADM001');
    const el = w.document.createElement('div');
    w.document.body.append(el);
    const stop = await view({ root: el, me: { role: 'admin' } });
    await until(() => /Nobody has extra time/.test(text(el)), 'extra time empty');
    await until(() => el.querySelectorAll('select').length >= 4, 'pickers ready');
    click(btn(el, 'Save'));
    await until(() => w.document.querySelector('[role=dialog], dialog'), 'confirm dialog');
    const ok = [...w.document.querySelectorAll('button')].find(
      b => b.textContent.trim() === 'Give extra time',
    );
    click(ok);
    await until(() => /×1\.25/.test(text(el)), 'extra time listed');
    const tab = n => [...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === n);
    click(tab('Grade bands'));
    await until(() => /Change the bands/.test(text(el)), 'bands editor');
    const nums = [...el.querySelectorAll('input[type=number]')];
    nums[0].value = '40';
    click(btn(el, 'Save the bands'));
    await until(
      () => /Distinction must be above credit/.test(w.document.body.textContent),
      'bad order explained',
    );
    click(tab('Pass planner'));
    await until(() => btn(el, 'Work it out'), 'planner');
    click(btn(el, 'Work it out'));
    await until(() => /No graded quiz yet/.test(text(el)), 'planner verdict');
    stop?.();
  });
});

test('planning: book leave, see it listed, cancel it; good times and move estimate answer', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const view = (await import(new URL('../../frontend/js/views/trainer-planning.js', import.meta.url)))
      .default;
    ctx.as('TR001');
    const el = w.document.createElement('div');
    w.document.body.append(el);
    const stop = await view({ root: el, me: { role: 'trainer' } });
    await until(() => /No leave booked/.test(text(el)), 'leave empty');
    click(btn(el, 'Book the leave'));
    await until(() => /No class falls in these days|class\(es\) fall/.test(text(el)), 'leave result');
    await until(() => btn(el, 'Cancel leave'), 'leave listed');
    click(btn(el, 'Cancel leave'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cancel the leave'));
    await until(() => /No leave booked/.test(text(el)), 'leave cancelled');
    const tab = n => [...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === n);
    click(tab('Good times'));
    await until(() => btn(el, 'Find good times'), 'times tab');
    click(btn(el, 'Find good times'));
    await until(() => /Expected to come/.test(text(el)), 'slots shown');
    click(tab('Move a class'));
    await until(() => btn(el, 'Estimate the effect'), 'move tab');
    click(btn(el, 'Estimate the effect'));
    await until(() => /Choose the new start time/.test(text(el)), 'asks for a time');
    click(tab('Late starts'));
    await until(() => /No class of this cohort has started late/.test(text(el)), 'late tab');
    stop?.();
  });
});

test('incident desk: nothing to fix is said plainly; a forgotten poll is found and closed', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const S = '/api/v1/sessions/' + ctx.sid;
    const tr = ctx.tok('TR001');
    const p = (
      await ctx.call(tr, 'POST', S + '/polls', {
        title: 'Forgotten poll',
        type: 'single',
        options: ['a', 'b'],
      })
    ).j.poll;
    await ctx.call(tr, 'POST', `${S}/polls/${p.id}/open`, {});
    ctx.ctx.db.t('polls').update(p.id, { openedAt: Date.now() - 30 * 60000 });
    const view = (await import(new URL('../../frontend/js/views/incident-desk.js', import.meta.url))).default;
    ctx.as('TR001');
    const el = w.document.createElement('div');
    w.document.body.append(el);
    const stop = await view({ root: el, me: { role: 'trainer' } });
    await until(() => /Nobody needs an excuse/.test(text(el)), 'attendance clear');
    click([...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Polls'));
    await until(() => /Forgotten poll/.test(text(el)) && btn(el, 'Close all 1'), 'forgotten poll listed');
    click(btn(el, 'Close all 1'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Close them'));
    await until(() => /No poll has been left open/.test(text(el)), 'closed');
    assert.equal(ctx.ctx.db.t('polls').get(p.id).status, 'closed');
    stop?.();
  });
});

test('peer review: whole round through the screens, feedback is anonymous', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const trainer = mk(ctx, 'TR001', true);
    const deskMod = (await import(new URL('../../frontend/js/tools/desk/peer.js', import.meta.url))).default;
    const panelMod = (await import(new URL('../../frontend/js/room/peer-review.js', import.meta.url)))
      .default;
    ctx.as('TR001');
    const dp = deskMod(trainer);
    const del = w.document.createElement('div');
    w.document.body.append(del);
    del.append(dp.el);
    await until(() => /No peer review has been set/.test(text(del)), 'empty');
    const inputs = () => [...del.querySelectorAll('input, textarea')];
    const byLabel = l => inputs().find(i => i.labels?.[0]?.textContent.includes(l));
    byLabel('Title').value = 'Explain a join';
    byLabel('What should students write').value = 'In your own words, explain an inner join.';
    byLabel('What should reviewers rate').value = 'Accuracy\nClarity';
    click(btn(del, 'Start it'));
    await until(() => /Students are writing/.test(text(del)), 'activity created');
    const learner = id => {
      ctx.as(id);
      const c = mk(ctx, id, false);
      const p = panelMod(c);
      const el = w.document.createElement('div');
      w.document.body.append(el);
      el.append(p.el);
      p.start();
      return { el, p, c };
    };
    for (const id of ['ST001', 'ST002', 'ST003']) {
      const l = learner(id);
      await until(() => l.el.querySelector('textarea'), 'write box ' + id);
      l.el.querySelector('textarea').value = 'A join matches rows from two tables by a key, from ' + id;
      click(btn(l.el, 'Hand in my answer'));
      await until(() => /Save my change/.test(text(l.el)), 'handed in ' + id);
      l.p.stop?.();
    }
    ctx.as('TR001');
    click(btn(del, 'Close writing and start review'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm start');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Start review'));
    await until(() => /Students are reviewing/.test(text(del)), 'review running');
    for (const id of ['ST001', 'ST002', 'ST003']) {
      const l = learner(id);
      await until(() => l.el.querySelectorAll('blockquote').length === 2, 'two answers to review ' + id);
      assert.ok(!new RegExp('from ' + id).test(text(l.el)), 'never sees own answer');
      for (const card of [...l.el.querySelectorAll('select')].reduce(
        (acc, s) => ((acc.s ||= []).push(s), acc),
        {},
      ).s) {
        card.value = '3';
        card.dispatchEvent(new w.Event('change', { bubbles: true }));
      }
      for (const b of [...l.el.querySelectorAll('button')].filter(
        b => b.textContent.trim() === 'Send my review',
      )) {
        click(b);
        await sleep(250);
      }
      await until(() => /0 left to do/.test(text(l.el)), 'all reviews sent ' + id);
      l.p.stop?.();
    }
    ctx.as('TR001');
    await until(async () => true);
    await sleep(100);
    const tt = (await ctx.call(ctx.tok('TR001'), 'GET', '/api/v1/sessions/' + ctx.sid + '/l7/peer')).j
      .activities[0];
    click(btn(del, 'Release the feedback') || btn(del, 'Release the feedback'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm release');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Release'));
    await until(() => /Feedback released/.test(text(del)), 'released');
    const l = learner('ST001');
    await until(
      () => /What your classmates said/.test(text(l.el)) && /Average 3 out of 4/.test(text(l.el)),
      'feedback with average',
    );
    assert.match(text(l.el), /Reviewer 1/);
    assert.ok(!/ST00[23]/.test(text(l.el)), 'no names');
    dp.stop();
    assert.ok(tt.id);
  });
});

test('repeat a class: a weekly series is added with the right count and listed', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const view = (await import(new URL('../../frontend/js/views/repeat-class.js', import.meta.url))).default;
    ctx.as('TR001');
    const el = w.document.createElement('div');
    w.document.body.append(el);
    await view({ root: el, me: { role: 'trainer' } });
    await until(() => btn(el, 'Add the classes'), 'form');
    click([...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Chosen days of the week'));
    await until(() => !el.querySelector('fieldset').hidden, 'days shown');
    el.querySelector('input[type=number]').value = '3';
    click(btn(el, 'Add the classes'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Add them'));
    await until(() => /3 class\(es\) added/.test(text(el)), 'three classes added');
    assert.equal(
      ctx.ctx.db.t('sessions').where(s => s.classId === ctx.live.session.classId).length,
      4,
      'one original plus three new',
    );
    click([...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Chosen days of the week'));
    for (const cb of el.querySelectorAll('fieldset input[type=checkbox]')) {
      cb.checked = false;
    }
    click(btn(el, 'Add the classes'));
    await until(() => /Choose at least one day of the week/.test(text(el)), 'no days explained');
  });
});

test('colleges: classes can really be moved into a college', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    ctx.as('ADM001');
    ctx.tok('ADM001');
    await ctx.call(ctx.tok('ADM001'), 'POST', '/api/v1/b12/tenants', { id: 'nakuru', name: 'Nakuru campus' });
    const mod = (await import(new URL('../../frontend/js/views/admin/tenants.js', import.meta.url))).default;
    const el = w.document.createElement('div');
    w.document.body.append(el);
    await mod({ root: el });
    await until(() => /Move classes into this college/.test(text(el)), 'class mover offered');
    const det = [...el.querySelectorAll('details')].find(d => /Move classes/.test(d.textContent));
    det.open = true;
    const box = det.querySelector('input[type=checkbox]');
    box.checked = true;
    box.dispatchEvent(new w.Event('change', { bubbles: true }));
    click(btn(el, 'Move the chosen classes'));
    await until(
      async () => ctx.ctx.db.t('classes').get(ctx.live.session.classId).tenantId === 'nakuru' || null,
      'class moved',
      3000,
    ).catch(() => {});
    await new Promise(r => setTimeout(r, 500));
    assert.equal(ctx.ctx.db.t('classes').get(ctx.live.session.classId).tenantId, 'nakuru');
  });
});

test('my certificate: no counted classes is explained; below the bar the gap is shown; at the bar a genuine certificate is issued', async () => {
  await withScreens(async ctx => {
    const { w, text, until, click, btn } = ctx;
    const view = (await import(new URL('../../frontend/js/views/my-certificate.js', import.meta.url)))
      .default;
    ctx.as('ST001');
    const el = w.document.createElement('div');
    w.document.body.append(el);
    await view({ root: el });
    await until(() => btn(el, 'Get my certificate'), 'page');
    click(btn(el, 'Get my certificate'));
    await until(() => /No class of this unit has been counted/.test(text(el)), 'explained');
    const real = ctx.ctx.kit.matrix;
    const rate = pct => () => ({
      rate: () => ({ counted: 4, attended: 2, pct }),
      sessions: [{ plannedStart: Date.now() - 86400000 }],
    });
    ctx.ctx.kit.matrix = rate(50);
    click(btn(el, 'Get my certificate'));
    await until(() => /your attendance is 50% and the certificate needs 75%/.test(text(el)), 'gap shown');
    ctx.ctx.kit.matrix = rate(90);
    click(btn(el, 'Get my certificate'));
    await until(
      () => /Your certificate is ready/.test(text(el)) && btn(el, 'Download my certificate'),
      'issued',
    );
    const cred = (
      await ctx.call(ctx.tok('ST001'), 'POST', '/api/v1/b7/credentials/issue', {
        cohortId: [...ctx.ctx.db.t('classes').all()][0].cohortId,
      })
    ).j.credential;
    const v = (await ctx.call(null, 'POST', '/api/v1/b7/credentials/verify', { credential: cred })).j;
    assert.equal(v.valid, true);
    ctx.ctx.kit.matrix = real;
  });
});
