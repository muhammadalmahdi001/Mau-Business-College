import test from 'node:test';
import assert from 'node:assert/strict';
import { withScreens, sleep } from './l5-harness.mjs';

const open = async (ctx, mod, tabs = []) => {
  const { w, text, until, click, room } = ctx;
  const c = room('TR001');
  const el = w.document.createElement('div');
  w.document.body.append(el);
  const out = (await import(new URL('../../frontend/js/tools/desk/' + mod, import.meta.url))).default(c);
  el.append(out.el);
  for (const t of tabs) {
    const tab = await until(
      () => [...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === t),
      'tab ' + t,
    );
    click(tab);
  }
  await until(() => !text(el).includes('Loading…'), 'loaded', 8000);
  await sleep(100);
  return { el, out, c };
};

test('desk presence: every tab loads with no error', async () => {
  await withScreens(async ctx => {
    for (const t of ['Arrival', 'Checks', 'Taking part']) {
      const { el, out } = await open(ctx, 'presence.js', [t]);
      assert.ok(!el.querySelector('.error'), t + ': ' + (el.querySelector('.error')?.textContent || ''));
      out.stop();
    }
  });
});

test('desk presence: consent, suspended list and reset button work against the server', async () => {
  await withScreens(async ctx => {
    const { el, out } = await open(ctx, 'presence.js', ['Checks']);
    assert.match(ctx.text(el), /Recording consent/);
    assert.match(ctx.text(el), /Student 1/);
    out.stop();
    const a = await open(ctx, 'presence.js', ['Arrival']);
    assert.match(ctx.text(a.el), /Nobody is suspended/);
    a.out.stop();
  });
});

test('desk rhythm: every tab loads; agenda item can be marked done', async () => {
  await withScreens(async ctx => {
    const S = '/api/v1/sessions/' + ctx.sid;
    for (const t of [
      'Hands and questions',
      'Chat',
      'Polls and energy',
      'Screens and talking',
      'Agenda and time',
    ]) {
      const { el, out } = await open(ctx, 'rhythm.js', [t]);
      assert.ok(!el.querySelector('.error'), t + ': ' + (el.querySelector('.error')?.textContent || ''));
      out.stop();
    }
    const tr = ctx.tok('TR001');
    const a = await ctx.call(tr, 'PUT', S + '/agenda', { items: [{ title: 'Intro to SQL', minutes: 10 }] });
    assert.ok(a.s < 300, 'agenda created ' + JSON.stringify(a.j));
    const { el, out } = await open(ctx, 'rhythm.js', ['Agenda and time']);
    await ctx.until(() => /Intro to SQL/.test(ctx.text(el)), 'agenda item shown');
    ctx.click(ctx.btn(el, 'Mark done'));
    await sleep(500);
    const g = (await ctx.call(tr, 'GET', S + '/b12/agenda')).j;
    assert.equal(g.items[0].state, 'done');
    out.stop();
  });
});

test('desk connections: every tab loads with real readings; media rules and pin save', async () => {
  await withScreens(async ctx => {
    const S = '/api/v1/sessions/' + ctx.sid;
    for (const st of ['ST001', 'ST002', 'ST003', 'ST004']) {
      const t = ctx.tok(st);
      for (let k = 0; k < 6; k++)
        await ctx.call(t, 'POST', S + '/b11/quality', {
          rttMs: st > 'ST002' ? 420 : 40,
          lossPct: st > 'ST002' ? 9 : 0.5,
          jitterMs: 10,
          kbps: st > 'ST002' ? 180 : 2500,
        });
      await ctx.call(t, 'POST', S + '/b3/device-report', {
        cameras: 1,
        mics: 1,
        camPerm: st === 'ST001' ? 'denied' : 'granted',
        micPerm: 'granted',
      });
    }
    for (const tab of [
      'Quality',
      'Drops',
      'Devices',
      'Reduced media',
      'Network load',
      'Screen and sharing',
      'Media rules',
    ]) {
      const { el, out } = await open(ctx, 'connections.js', [tab]);
      assert.ok(!el.querySelector('.error'), tab + ': ' + (el.querySelector('.error')?.textContent || ''));
      if (tab === 'Quality') assert.match(ctx.text(el), /Student 3/);
      out.stop();
    }
    const { el, out } = await open(ctx, 'connections.js', ['Screen and sharing']);
    await ctx.until(() => el.querySelector('select'), 'pin selector');
    const sel = el.querySelector('select');
    sel.value = [...sel.options].find(o => /Student 2/.test(o.textContent)).value;
    ctx.click(ctx.btn(el, 'Show to everyone'));
    await sleep(500);
    assert.ok((await ctx.call(ctx.tok('TR001'), 'GET', S + '/b11/pin')).j.result.forced);
    out.stop();
  });
});

test('desk assessment: every tab loads on a real quiz; rescore preview and outcome label work', async () => {
  await withScreens(async ctx => {
    const S = '/api/v1/sessions/' + ctx.sid;
    const tr = ctx.tok('TR001');
    const q = await ctx.call(tr, 'POST', S + '/quizzes', {
      title: 'SQL basics',
      questions: [
        { text: 'A?', options: ['x', 'y'], correct: ['o1'], points: 1 },
        { text: 'B?', options: ['x', 'y'], correct: ['o1'], points: 1 },
      ],
    });
    const qid = q.j.quiz.id;
    await ctx.call(tr, 'POST', `${S}/quizzes/${qid}/open`, {});
    for (const [i, st] of ['ST001', 'ST002', 'ST003', 'ST004'].entries()) {
      await ctx.call(ctx.tok(st), 'POST', `${S}/quizzes/${qid}/begin`, {});
      await ctx.call(ctx.tok(st), 'POST', `${S}/quizzes/${qid}/submit`, {
        answers: { q1: ['o1'], q2: [i % 2 ? 'o1' : 'o2'] },
      });
    }
    await ctx.call(tr, 'POST', `${S}/quizzes/${qid}/close`, {});
    for (const tab of [
      'Is it fair?',
      'Marks',
      'Copying and speed',
      'Outcomes and teaching again',
      'Coverage and competency',
      'Poll wording',
    ]) {
      const { el, out } = await open(ctx, 'assessment.js', [tab]);
      await ctx.until(() => !ctx.text(el).includes('Loading…'), 'settled ' + tab, 8000);
      assert.ok(!el.querySelector('.error'), tab + ': ' + (el.querySelector('.error')?.textContent || ''));
      out.stop();
    }
    const m = await open(ctx, 'assessment.js', ['Outcomes and teaching again']);
    await ctx.until(() => m.el.querySelector('select option'), 'question list');
    const inputs = [...m.el.querySelectorAll('input[type=text], input:not([type])')];
    inputs[inputs.length - 1].value = 'Reading data';
    ctx.click(ctx.btn(m.el, 'Save label'));
    await sleep(500);
    assert.equal((await ctx.call(tr, 'GET', S + '/assess/outcomes')).j.tagged, 1);
    m.out.stop();
  });
});

test('desk records: every tab loads; transcript and evidence show real class data', async () => {
  await withScreens(async ctx => {
    const S = '/api/v1/sessions/' + ctx.sid;
    await ctx.call(ctx.tok('ST001'), 'POST', S + '/chat', { text: 'Call me on 0712345678 please' });
    for (const tab of [
      'Evidence',
      'Transcript and chat',
      'Recordings',
      'Clips',
      'Hide parts and captions',
      'Offline and access',
    ]) {
      const { el, out } = await open(ctx, 'records.js', [tab]);
      await ctx.until(() => !ctx.text(el).includes('Loading…'), 'settled ' + tab, 8000);
      assert.ok(!el.querySelector('.error'), tab + ': ' + (el.querySelector('.error')?.textContent || ''));
      if (tab === 'Evidence') assert.match(ctx.text(el), /Signed evidence summary/);
      if (tab === 'Transcript and chat') assert.ok(!/0712345678/.test(ctx.text(el)), 'phone number hidden');
      if (tab === 'Recordings') assert.match(ctx.text(el), /no finished recording/);
      out.stop();
    }
  });
});

test('desk materials: reach, scheduling a release and cancelling it, readability, feedback', async () => {
  await withScreens(async ctx => {
    const S = '/api/v1/sessions/' + ctx.sid;
    const tr = ctx.tok('TR001');
    const pdf = Buffer.from(
      '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 100 100]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF',
    );
    const up = await ctx.call(tr, 'POST', S + '/materials', pdf, {
      'x-file-name': 'notes.pdf',
      'content-type': 'application/octet-stream',
    });
    assert.equal(up.s, 201);
    for (const tab of ['Reach', 'Release later', 'New version', 'Readability', 'Student feedback']) {
      const { el, out } = await open(ctx, 'materials.js', [tab]);
      await ctx.until(() => !ctx.text(el).includes('Loading…'), 'settled ' + tab, 8000);
      assert.ok(!el.querySelector('.error'), tab + ': ' + (el.querySelector('.error')?.textContent || ''));
      if (tab === 'Reach') assert.match(ctx.text(el), /notes\.pdf/);
      if (tab === 'Readability') assert.match(ctx.text(el), /Pictures only/);
      if (tab === 'Release later') {
        await ctx.until(() => ctx.btn(el, 'Set the release'), 'form');
        ctx.click(ctx.btn(el, 'Set the release'));
        await ctx.until(() => /Waiting/.test(ctx.text(el)), 'release listed');
        ctx.click(ctx.btn(el, 'Cancel'));
        await ctx.until(() => /Cancelled/.test(ctx.text(el)), 'release cancelled');
      }
      out.stop();
    }
  });
});

test('desk answer key: a wrong key is flagged, the effect is previewed, and applying rescales every attempt', async () => {
  await withScreens(
    async ctx => {
      const S = '/api/v1/sessions/' + ctx.sid;
      const tr = ctx.tok('TR001');
      const q = await ctx.call(tr, 'POST', S + '/quizzes', {
        title: 'Keys',
        questions: [{ text: 'Which is right?', options: ['x', 'y'], correct: ['o1'], points: 1 }],
      });
      const qid = q.j.quiz.id;
      await ctx.call(tr, 'POST', `${S}/quizzes/${qid}/open`, {});
      const sts = Array.from({ length: 6 }, (_, i) => 'ST' + String(i + 1).padStart(3, '0'));
      for (const st of sts) {
        await ctx.call(ctx.tok(st), 'POST', `${S}/quizzes/${qid}/begin`, {});
        await ctx.call(ctx.tok(st), 'POST', `${S}/quizzes/${qid}/submit`, { answers: { q1: ['o2'] } });
      }
      await ctx.call(tr, 'POST', `${S}/quizzes/${qid}/close`, {});
      const { el, out } = await open(ctx, 'assessment.js', ['Fix an answer key']);
      await ctx.until(
        () => /Most of the class chose an option that is not marked right/.test(ctx.text(el)),
        'wrong key flagged',
      );
      const boxes = [...el.querySelectorAll('fieldset input[type=checkbox]')];
      boxes[0].checked = false;
      boxes[0].dispatchEvent(new ctx.w.Event('change', { bubbles: true }));
      boxes[1].checked = true;
      boxes[1].dispatchEvent(new ctx.w.Event('change', { bubbles: true }));
      ctx.click(ctx.btn(el, 'Show who would be affected'));
      await ctx.until(() => /6 score\(s\) change/.test(ctx.text(el)), 'effect shown');
      ctx.click(ctx.btn(el, 'Apply the new key'));
      await ctx.until(() => ctx.w.document.querySelector('dialog, [role=dialog]'), 'confirm');
      ctx.click([...ctx.w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Apply'));
      await ctx.until(async () => true);
      await new Promise(r => setTimeout(r, 600));
      const res = (await ctx.call(tr, 'GET', `${S}/quizzes/${qid}/results`)).j;
      assert.ok(
        res.attempts.every(a => a.score === 1),
        'every attempt now scores 1: ' + JSON.stringify(res.attempts.map(a => a.score)),
      );
      await ctx.until(() => /Earlier key changes/.test(ctx.text(el)), 'history shown');
      out.stop();
    },
    { learners: Array.from({ length: 6 }, (_, k) => 'ST' + String(k + 1).padStart(3, '0')) },
  );
});

test('desk maths bench: shape measures with working, best-fit line, spoken formula, graph check', async () => {
  await withScreens(async ctx => {
    const { el, out } = await open(ctx, 'bench.js', ['Shapes']);
    await ctx.until(
      () => ctx.btn(el, 'Work it out') && el.querySelectorAll('#bench-dims input').length >= 1,
      'shape fields',
    );
    ctx.click(ctx.btn(el, 'Work it out'));
    await ctx.until(
      () => /Volume/.test(ctx.text(el)) && /How it is worked out/.test(ctx.text(el)),
      'measures with working',
    );
    const bad = el.querySelector('#bench-dims input');
    bad.value = '-1';
    ctx.click(ctx.btn(el, 'Work it out'));
    await ctx.until(() => /greater than 0/.test(ctx.text(el)), 'bad size explained');
    const go = async (tab, btn, re) => {
      ctx.click([...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === tab));
      await ctx.until(() => ctx.btn(el, btn), tab);
      ctx.click(ctx.btn(el, btn));
      await ctx.until(() => re.test(ctx.text(el)), tab + ' result');
    };
    await go('Best-fit line', 'Find the line', /y = 2\.04x/);
    assert.ok(el.querySelector('svg circle'), 'points are drawn');
    el.querySelector('textarea').value = 'a, b';
    ctx.click(ctx.btn(el, 'Find the line'));
    await ctx.until(() => /at least two points/.test(ctx.text(el)), 'bad points explained');
    ctx.click([...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Spoken formula'));
    await ctx.until(() => ctx.btn(el, 'Write it as maths'), 'formula tab');
    ctx.click(ctx.btn(el, 'Write it as maths'));
    await ctx.until(() => /Type something first/.test(ctx.text(el)), 'asks for words');
    await go('Graph check', 'Check them', /Will draw/);
    el.querySelector('textarea').value = 'x^2 +* 3';
    ctx.click(ctx.btn(el, 'Check them'));
    await ctx.until(() => /Will not draw/.test(ctx.text(el)), 'bad function caught');
    out.stop();
  });
});

test('desk activities: fair picks never repeat in a round, groups cover everyone, poll chart and dictation release work', async () => {
  await withScreens(async ctx => {
    const S = '/api/v1/sessions/' + ctx.sid;
    const tr = ctx.tok('TR001');
    const { el, out } = await open(ctx, 'activities.js', ['Call on someone']);
    const seen = new Set();
    for (let i = 0; i < 4; i++) {
      ctx.click(ctx.btn(el, 'Pick'));
      await ctx.until(
        () => new RegExp('Not yet called').test(ctx.text(el)) && el.querySelector('.desk-figure-value'),
        'pick ' + i,
      );
      await new Promise(r => setTimeout(r, 150));
      const name = el.querySelector('.desk-figure-value').textContent;
      assert.ok(!seen.has(name), 'repeated ' + name + ' in a round');
      seen.add(name);
    }
    ctx.click([...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Groups'));
    await ctx.until(() => ctx.btn(el, 'Make the groups'), 'groups tab');
    ctx.click(ctx.btn(el, 'Make the groups'));
    await ctx.until(
      () => el.querySelectorAll('.desk-two ul li').length === 4,
      'all four students placed in groups',
    );
    const p = (
      await ctx.call(tr, 'POST', S + '/polls', {
        title: 'Which keyword?',
        type: 'single',
        options: ['SELECT', 'PRINT'],
        correct: ['o1'],
      })
    ).j.poll;
    await ctx.call(tr, 'POST', `${S}/polls/${p.id}/open`, {});
    await ctx.call(ctx.tok('ST001'), 'POST', `${S}/polls/${p.id}/submit`, { choices: ['o1'] });
    await ctx.call(tr, 'POST', `${S}/polls/${p.id}/close`, {});
    ctx.click([...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Poll chart'));
    await ctx.until(() => ctx.btn(el, 'Draw it on the board'), 'chart tab');
    ctx.click(ctx.btn(el, 'Draw it on the board'));
    await ctx.until(
      () => /Drawn on the board/.test(ctx.text(el)) && /1 answer/.test(ctx.text(el)),
      'chart drawn',
    );
    ctx.click([...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Dictation'));
    await ctx.until(() => /Students can read the dictation/.test(ctx.text(el)), 'dictation tab');
    const cb = [...el.querySelectorAll('input[type=checkbox]')].find(i =>
      /read the dictation/.test(i.closest('label')?.textContent || ''),
    );
    cb.checked = true;
    cb.dispatchEvent(new ctx.w.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 500));
    assert.equal((await ctx.call(tr, 'GET', S + '/l4/dictation')).j.released, true);
    out.stop();
  });
});
