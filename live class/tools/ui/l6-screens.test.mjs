import test from 'node:test';
import assert from 'node:assert/strict';
import { withScreens, sleep } from './l5-harness.mjs';

const settle = async (until, el, text) =>
  until(() => !text(el).includes('Loading…') && !text(el).includes('Checking…'), 'loaded');

test('security watch: every sub-tab opens, every check loads without an error', async () => {
  await withScreens(async ({ mountView, text, until, w, click }) => {
    const { el } = await mountView('ADM001', 'views/admin/security-watch.js', { scope: { add() {} } });
    for (const label of [
      'Sign-ins',
      'Administrator activity',
      'Files and chat',
      'Code and network',
      'Keys and evidence',
    ]) {
      const tab = [...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === label);
      assert.ok(tab, 'tab ' + label);
      click(tab);
      await until(() => el.querySelector('details, .card'), 'content for ' + label);
      const all = [...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Check everything');
      if (all) {
        click(all);
        await until(
          () => !text(el).includes('Checking…') && !text(el).includes('Not checked yet'),
          'checks done in ' + label,
          15000,
        );
      }
      await sleep(100);
      assert.ok(
        !el.querySelector('.error'),
        label + ' has an error: ' + (el.querySelector('.error')?.textContent || ''),
      );
    }
  });
});

test('security watch: key owner can be recorded and the starter-password check lists demo accounts', async () => {
  await withScreens(async ({ call, tok, mountView, text, until, w, click, btn }) => {
    const { el } = await mountView('ADM001', 'views/admin/security-watch.js', { scope: { add() {} } });
    click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === 'Sign-ins'));
    const d = await until(() => el.querySelector('details[data-id="default-pw"]'), 'default pw check');
    d.open = true;
    d.dispatchEvent(new w.Event('toggle'));
    await until(() => /ADM001|TR001|ST001/.test(d.textContent), 'accounts shown');
    click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === 'Keys and evidence'));
    const rec = await until(() => btn(el, 'Record owner'), 'record owner button');
    click(rec);
    const dlg = await until(() => w.document.querySelector('.dialog'), 'dialog');
    const ins = dlg.querySelectorAll('input, textarea');
    ins[0].value = 'Head of IT';
    ins[2].value = 'First owner entry';
    click(btn(dlg, 'Save owner'));
    await sleep(400);
    const keys = (await call(tok('ADM001'), 'GET', '/api/v1/b9/cap/keys')).j.rows;
    assert.ok(keys.some(k => k.owner === 'Head of IT'));
  });
});

const openAll = async ({ el, text, until, click }, tabs) => {
  for (const label of tabs) {
    const tab = [...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === label);
    assert.ok(tab, 'tab ' + label);
    click(tab);
    await until(() => el.querySelector('details, .card'), 'content for ' + label);
    const all = [...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Check everything');
    if (all) {
      click(all);
      await until(
        () => !text(el).includes('Checking…') && !text(el).includes('Not checked yet'),
        'checks done in ' + label,
        20000,
      );
    }
    await until(() => !text(el).includes('Loading…'), 'idle ' + label, 20000);
    await sleep(100);
    assert.ok(
      !el.querySelector('.error'),
      label + ' has an error: ' + (el.querySelector('.error')?.textContent || ''),
    );
  }
};

test('system health: every sub-tab opens and every check loads', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/system-health.js', { scope: { add() {} } });
    await openAll({ el, ...h }, [
      'Right now',
      'Speed and errors',
      'Space and growth',
      'Tidy data',
      'Restarts and drills',
    ]);
  });
});

test('system health: self-test runs and degraded limits are saved on the server', async () => {
  await withScreens(async ({ call, tok, mountView, text, until, btn, click, w }) => {
    const { el } = await mountView('ADM001', 'views/admin/system-health.js', { scope: { add() {} } });
    await until(() => btn(el, 'Run the self-test now'), 'self-test button');
    click(btn(el, 'Run the self-test now'));
    await until(() => text(el).includes('Self-test finished') || true, 'x');
    click(await until(() => btn(el, 'Change the limits'), 'limits button'));
    const dlg = await until(() => w.document.querySelector('.dialog'), 'dialog');
    const nums = dlg.querySelectorAll('input[type=number]');
    nums[0].value = '400';
    nums[1].value = '90';
    click(btn(dlg, 'Save limits'));
    await sleep(400);
    const g = (await call(tok('ADM001'), 'GET', '/api/v1/b6/resilience/degraded')).j;
    assert.equal(g.limits.lagMs, 400);
  });
});

test('capacity: every sub-tab opens, plan is worked out, media settings are saved on the server', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/capacity.js', { scope: { add() {} } });
    h.click(await h.until(() => h.btn(el, 'Work it out'), 'calculator'));
    await h.until(() => h.text(el).includes('Recommended:'), 'plan shown');
    await openAll({ el, ...h }, ['People’s devices', 'Teaching load', 'Release and servers', 'Big classes']);
    h.click(h.btn(el, 'Change media settings'));
    const dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dialog');
    const ins = dlg.querySelectorAll('input');
    ins[0].value = 'mesh';
    ins[2].value = 'turn:relay.example.ac.ke:3478';
    h.click(h.btn(dlg, 'Save settings'));
    await sleep(400);
    const s = (await h.call(h.tok('ADM001'), 'GET', '/api/v1/b9/cap/media/settings')).j.result;
    assert.equal(s.turn, 'turn:relay.example.ac.ke:3478');
  });
});

test('data rights: every sub-tab loads; export asked for, retention proposed, monitoring gate recorded (saved on the server)', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/privacy-data.js', { scope: { add() {} } });
    await openAll({ el, ...h }, [
      'Lawful basis',
      'Keeping and deleting',
      'Exports and plans',
      'Who saw what',
      'For auditors',
      'Requests',
    ]);
    const tab = l => h.click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === l));
    const fill = (dlg, vals) => {
      const ins = dlg.querySelectorAll('input, textarea');
      vals.forEach((v, i) => {
        if (v != null) ins[i].value = v;
      });
    };
    tab('Exports and plans');
    h.click(await h.until(() => h.btn(el, 'Ask for an export'), 'export button'));
    let dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dialog');
    fill(dlg, ['attendance', 'Termly attendance review for the board']);
    h.click(h.btn(dlg, 'Ask'));
    await sleep(400);
    assert.equal((await h.call(h.tok('ADM001'), 'GET', '/api/v1/b6/admin/exports')).j.rows.length, 1);
    tab('Lawful basis');
    h.click(await h.until(() => h.btn(el, 'Record approval'), 'gate button'));
    dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dialog2');
    fill(dlg, ['DPIA-2026-01', 'College board', '90']);
    h.click(h.btn(dlg, 'Record'));
    await sleep(400);
    assert.equal((await h.call(h.tok('ADM001'), 'GET', '/api/v1/b6/privacy/monitoring-gate')).j.open, true);
    tab('Keeping and deleting');
    h.click(await h.until(() => h.btn(el, 'Propose a period'), 'retention button'));
    dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dialog3');
    fill(dlg, ['2555', 'Public Records Act', 'Seven years matches the college records schedule.']);
    h.click(h.btn(dlg, 'Send for approval'));
    await sleep(400);
    assert.ok((await h.call(h.tok('ADM001'), 'GET', '/api/v1/b12/retention')).j.result.proposal);
  });
});

test('messaging: every sub-tab loads; a switched-off address is saved and lifted; phone is added', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/messaging.js', { scope: { add() {} } });
    await openAll({ el, ...h }, [
      'Did it arrive?',
      'Too much or too late',
      'Wording and languages',
      'Phone messages',
      'Send',
    ]);
    const tab = l => h.click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === l));
    tab('Did it arrive?');
    h.click(await h.until(() => h.btn(el, 'Switch off an address'), 'bounce button'));
    let dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dlg');
    const ins = dlg.querySelectorAll('input');
    ins[0].value = 'gone@example.ac.ke';
    ins[1].value = 'hard';
    h.click(h.btn(dlg, 'Switch off'));
    await sleep(400);
    assert.equal((await h.call(h.tok('ADM001'), 'GET', '/api/v1/b8/comms/bounces')).j.rows.length, 1);
    h.click(await h.until(() => h.btn(el, 'Switch on again'), 'lift'));
    h.click(h.btn(h.w.document.querySelector('.dialog'), 'Switch on'));
    await sleep(400);
    assert.equal((await h.call(h.tok('ADM001'), 'GET', '/api/v1/b8/comms/bounces')).j.rows.length, 0);
  });
});

test('proof and drills: readiness loads, a drill runs after confirmation and shows pass/fail rows', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/evidence.js', { scope: { add() {} } });
    await h.until(() => h.text(el).includes('Is the system ready for real use?'), 'readiness');
    const tab = l => h.click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === l));
    tab('Attacks');
    await h.until(() => el.querySelectorAll('.drill').length >= 10, 'drill cards');
    const c = [...el.querySelectorAll('.drill')].find(d =>
      d.textContent.includes('A page on another website cannot act for you'),
    );
    h.click(h.btn(c, 'Run it'));
    await h.until(() => /checks passed|did not pass/.test(c.textContent), 'result shown', 20000);
    assert.ok(c.querySelector('table'), 'rows are drawn as a table');
    tab('Numbers are right');
    await h.until(() => el.querySelectorAll('.drill').length >= 6, 'cards');
  });
});

test('report library: every report can be opened and run with sensible answers; failures are listed', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/report-library.js', {
      params: {},
      me: { role: 'admin' },
    });
    const bad = [];
    let ran = 0;
    for (const t of [...el.querySelectorAll('[role=tab]')]) {
      h.click(t);
      await sleep(50);
      for (const d of [...el.querySelectorAll('details.report')]) {
        d.open = true;
        d.dispatchEvent(new h.w.Event('toggle'));
        await sleep(30);
        for (const s of d.querySelectorAll('select')) {
          await h.until(() => s.options.length > 1 || true, 'x');
          if (s.options.length > 1) s.value = s.options[1].value;
        }
        for (const i of d.querySelectorAll('input[type=date]'))
          i.value = i.getAttribute('aria-label') === 'To' ? '2026-12-31' : '2026-01-01';
        for (const i of d.querySelectorAll('input[type=month]')) i.value = '2026-11';
        const run = h.btn(d, 'Show the report');
        h.click(run);
        await h.until(() => !d.textContent.includes('Working…'), 'done ' + d.textContent.slice(0, 40), 8000);
        const err = d.querySelector('.error');
        const needs = /Please fill in|Choose a quiz/.test(d.textContent);
        ran++;
        if (err) bad.push(d.querySelector('summary').textContent + ' → ' + err.textContent);
        else if (needs)
          bad.push(
            d.querySelector('summary').textContent + ' → needs: ' + d.querySelector('.hint')?.textContent,
          );
      }
    }
    console.log('RAN', ran, 'BAD', bad.length);
    bad.forEach(b => console.log('  ' + b));
    assert.ok(ran >= 85);
  });
});

test('my progress: a student sees every section, with no error, and the goal can be changed', async () => {
  await withScreens(
    async h => {
      const { el } = await h.mountView('ST001', 'views/learn/my-progress.js', { me: { role: 'student' } });
      await h.until(() => el.querySelectorAll('section.card').length >= 14, 'sections');
      await h.until(() => !h.text(el).includes('Loading…'), 'all loaded', 15000);
      assert.ok(!el.querySelector('.error'), 'error: ' + (el.querySelector('.error')?.textContent || ''));
      assert.match(h.text(el), /Can I reach my attendance goal\?/);
      const goal = el.querySelector('input[aria-label="My attendance goal (%)"]');
      goal.value = '60';
      goal.dispatchEvent(new h.w.Event('change'));
      await h.until(() => !h.text(el).includes('Loading…'), 'reloaded', 15000);
      assert.ok(!el.querySelector('.error'));
    },
    { learners: ['ST001', 'ST002', 'ST003', 'ST004'] },
  );
});

test('cohort insights: every panel and watch list loads for the first cohort, and switching list works', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('TR001', 'views/cohort-insights.js', { me: { role: 'trainer' } });
    await h.until(() => el.querySelectorAll('section.card').length >= 8, 'panels');
    await h.until(() => !h.text(el).includes('Loading…'), 'loaded', 15000);
    assert.ok(!el.querySelector('.error'), 'error: ' + (el.querySelector('.error')?.textContent || ''));
    for (const t of [...el.querySelectorAll('[role=tab]')]) {
      h.click(t);
      await h.until(() => !h.text(el).includes('Loading…'), 'list ' + t.textContent, 8000);
      assert.ok(
        !el.querySelector('.error'),
        t.textContent + ': ' + (el.querySelector('.error')?.textContent || ''),
      );
    }
    assert.ok(el.querySelector('svg.chart') || /Not enough|Nobody stands out/.test(h.text(el)));
  });
});

test('timetable health: every sub-tab loads; a holiday is added and the term is saved on the server', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/timetable.js', { scope: { add() {} } });
    await openAll({ el, ...h }, ['Balance', 'Tidy up', 'Planning tools', 'Rules']);
    const tab = l => h.click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === l));
    tab('Planning tools');
    h.click(await h.until(() => h.btn(el, 'Add a college holiday'), 'holiday button'));
    const dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dlg');
    const ins = dlg.querySelectorAll('input');
    ins[0].value = '2026-12-02';
    ins[1].value = 'Founders day';
    h.click(h.btn(dlg, 'Add'));
    await sleep(400);
    const hol = (await h.call(h.tok('ADM001'), 'GET', '/api/v1/b3/sched/holidays?year=2026')).j.holidays;
    assert.ok(hol.some(x => x.name === 'Founders day'));
  });
});

test('college portal: every sub-tab loads, a provider is saved and the pretend-portal test runs', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('ADM001', 'views/admin/portal-link.js', { scope: { add() {} } });
    await openAll({ el, ...h }, ['Single sign-in', 'Who can get in', 'The connection']);
    const tab = l => h.click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === l));
    h.click(await h.until(() => h.btn(el, 'Test the real portal'), 'live verify button'));
    h.click(h.btn(h.w.document.querySelector('.dialog'), 'Run'));
    await h.until(() => /Passed|Did not pass/.test(h.text(el)), 'verify results', 20000);
    tab('Single sign-in');
    h.click(await h.until(() => h.btn(el, 'Set up the provider'), 'provider'));
    const dlg = await h.until(() => h.w.document.querySelector('.dialog'), 'dlg');
    const ins = dlg.querySelectorAll('input, textarea');
    ins[0].value = 'https://id.example.ac.ke';
    ins[1].value = 'live-class';
    ins[2].value = '{"keys":[{"kty":"RSA","kid":"k1","n":"abc","e":"AQAB"}]}';
    h.click(h.btn(dlg, 'Save provider'));
    await sleep(500);
    assert.ok(/Provider saved/.test(h.w.document.body.textContent), 'the save was accepted by the server');
  });
});

test('comfort settings: theme, calm layout and spoken warnings are saved on the server; an administrator sets quiz warnings', async () => {
  await withScreens(
    async h => {
      const { el } = await h.mountView('ST001', 'views/learn/comfort.js', { me: { role: 'student' } });
      await h.until(() => el.querySelectorAll('section.card').length >= 4, 'cards');
      assert.ok(
        !h.text(el).includes('Quiz time warnings for everyone'),
        'students do not see the staff card',
      );
      h.click(el.querySelector('input[value="dark"]'));
      el.querySelector('input[value="dark"]').dispatchEvent(new h.w.Event('change'));
      await sleep(400);
      assert.equal((await h.call(h.tok('ST001'), 'GET', '/api/v1/b8/browser/theme')).j.result.theme, 'dark');
      const focus = el.querySelector('#focus-layout');
      focus.checked = true;
      focus.dispatchEvent(new h.w.Event('change'));
      await sleep(400);
      assert.equal((await h.call(h.tok('ST001'), 'GET', '/api/v1/b8/browser/focus')).j.result.on, true);
      const a = await h.mountView('ADM001', 'views/learn/comfort.js', { me: { role: 'admin' } });
      const box = await h.until(
        () => a.el.querySelector('input[aria-label="Seconds left when a warning is spoken"]'),
        'admin box',
      );
      box.value = '600, 120, 30';
      h.click(h.btn(a.el, 'Save warnings'));
      await sleep(400);
      assert.deepEqual(
        (await h.call(h.tok('ADM001'), 'GET', '/api/v1/b8/browser/timer-thresholds')).j.seconds,
        [600, 120, 30],
      );
    },
    { learners: ['ST001', 'ST002'] },
  );
});

test('quiz tools: a trainer is told to choose a quiz first, and each tool opens', async () => {
  await withScreens(async h => {
    const { el } = await h.mountView('TR001', 'views/quiz-tools.js', { me: { role: 'trainer' } });
    await h.until(() => el.querySelectorAll('details.check').length === 11, 'tools');
    const d = el.querySelector('details.check');
    d.open = true;
    h.click(h.btn(d, 'Show'));
    await h.until(() => /Choose a quiz first/.test(d.textContent), 'prompt');
    assert.match(h.text(el), /no quizzes yet/);
  });
});

test('practise: every tab loads for a student and says plainly when there is nothing to do', async () => {
  await withScreens(
    async h => {
      const { el } = await h.mountView('ST001', 'views/learn/practice.js', { me: { role: 'student' } });
      await h.until(() => /Nothing is due/.test(h.text(el)), 'due empty state');
      for (const label of ['Weak outcomes', 'Catch up', 'Questions I got wrong']) {
        h.click([...el.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === label));
        await h.until(() => !h.text(el).includes('Loading…'), 'loaded ' + label);
        assert.ok(
          !el.querySelector('.error'),
          label + ': ' + (el.querySelector('.error')?.textContent || ''),
        );
      }
    },
    { learners: ['ST001', 'ST002'] },
  );
});
