import test from 'node:test';
import assert from 'node:assert/strict';
import { withScreens, sleep } from './l5-harness.mjs';

test('automations: list, switch off, run once, change a setting (saved on the server)', async () => {
  await withScreens(async ({ call, tok, mountView, text, until, btn, click, w }) => {
    const { el } = await mountView('ADM001', 'views/admin/automations.js');
    await until(() => el.querySelectorAll('.automation-row').length > 50, 'rows drawn');
    assert.match(text(el), /Automations\s*2\d\d/);
    const row =
      el.querySelector('[data-id="abandoned-poll-closer"]') ||
      (() => {
        el.querySelector('input[type=search]').value = 'poll';
        el.querySelector('input[type=search]').dispatchEvent(new w.Event('input'));
        return el.querySelector('[data-id="abandoned-poll-closer"]');
      })();
    assert.ok(row, 'poll closer row');
    click(btn(row, 'Switch off'));
    await until(async () => true, 'x');
    await until(
      () => el.querySelector('[data-id="abandoned-poll-closer"]')?.textContent.includes('Switch on'),
      'toggled in the screen',
    );
    const list = (await call(tok('ADM001'), 'GET', '/api/v1/b3/automations')).j.automations;
    assert.equal(list.find(a => a.id === 'abandoned-poll-closer').enabled, false);
    click(btn(el.querySelector('[data-id="abandoned-poll-closer"]'), 'Run once now'));
    await until(
      () => (el.querySelector('[data-id="abandoned-poll-closer"]')?.textContent || '').includes('1 runs'),
      'ran once',
    );
    click(btn(el.querySelector('[data-id="abandoned-poll-closer"]'), 'Settings'));
    const box = await until(() => w.document.querySelector('.dialog input[type=number]'), 'settings dialog');
    box.value = '15';
    click(btn(w.document.querySelector('.dialog'), 'Save'));
    await sleep(300);
    const st = (await call(tok('ADM001'), 'GET', '/api/v1/b3/auto/abandoned-poll-closer/status')).j;
    assert.equal(st.config.afterMin, 15);
  });
});

test('timetable rules: add and remove a college day, save an assessment week, health checks load', async () => {
  await withScreens(async ({ call, tok, mountView, text, until, btn, click, w }) => {
    const { el } = await mountView('ADM001', 'views/admin/timetable-rules.js');
    await until(() => text(el).includes('Christmas Day'), 'holidays listed');
    await until(
      () => el.querySelectorAll('details').length === 6 && !text(el).includes('Checking the timetable'),
      'checks drawn',
    );
    const [date, name] = [el.querySelector('input[type=date]'), el.querySelector('input[maxlength="80"]')];
    date.value = '2026-12-02';
    name.value = 'College open day';
    click(btn(el, 'Add day'));
    await until(() => text(el).includes('College open day'), 'extra day shown');
    const hol = (await call(tok('ADM001'), 'GET', '/api/v1/b3/sched/holidays?year=2026')).j.holidays;
    assert.ok(hol.some(x => x.date === '2026-12-02' && x.source === 'admin'));
    click(btn(el, 'Remove'));
    click(btn(w.document.querySelector('.dialog'), 'Remove'));
    await until(() => !text(el).includes('College open day'), 'extra day removed');
    const wk = el.querySelector('input[type=week]');
    wk.value = '2026-W48';
    click(btn(el, 'Save assessment week'));
    await sleep(400);
    assert.match(text(el), /Assessment week saved|No regular class is booked|booked inside/);
  });
});

test('class controls: exam mode, announcements, slow mode, poll queue order, breakout rooms', async () => {
  await withScreens(async ({ call, tok, sid, room, text, until, btn, click, w }) => {
    const S = `/api/v1/sessions/${sid}`;
    const c = room('TR001');
    const screens = (await import('../../frontend/js/tools/class-controls.js')).default(c);
    const get = v => {
      const s = screens.find(x => x.value === v).build();
      const el = s.el || s;
      w.document.body.append(el);
      return { el, s };
    };
    // exam mode
    let { el } = get('exam');
    await until(() => btn(el, 'Start exam mode'), 'exam off screen');
    click(btn(el, 'Start exam mode'));
    click(btn(w.document.querySelector('.dialog'), 'Start exam mode'));
    await until(
      async () => (await call(tok('TR001'), 'GET', S + '/b3/exam-mode')).j.on === true,
      'exam on at server',
    );
    await until(() => btn(el, 'End exam mode'), 'screen shows end button');
    click(btn(el, 'End exam mode'));
    await until(() => btn(el, 'Start exam mode'), 'back to off');
    // announcements
    ({ el } = get('announce'));
    el.querySelector('textarea').value = 'Break in five minutes';
    click(btn(el, 'Schedule'));
    await until(() => text(el).includes('Break in five minutes'), 'announcement listed');
    click(btn(el, 'Cancel'));
    await until(() => text(el).includes('Cancelled'), 'cancelled');
    // chat control
    const chat = get('chat');
    el = chat.el;
    await until(() => text(el).includes('Slow mode is off'), 'slow mode off');
    el.querySelector('input[type=number]').value = '12';
    click(btn(el, 'Save'));
    await until(() => text(el).includes('once every 12 seconds'), 'slow mode on');
    assert.equal((await call(tok('TR001'), 'GET', S + '/b5/slow-mode')).j.seconds, 12);
    chat.s.stop();
    // poll queue
    ({ el } = get('polls'));
    const [q, opts] = [el.querySelector('input[type=text]'), el.querySelector('textarea')];
    for (const [qq, oo] of [
      ['Is the network layer ready?', 'Yes\nNo'],
      ['Which port does HTTPS use?', '80\n443\n22'],
    ]) {
      q.value = qq;
      opts.value = oo;
      click(btn(el, 'Add to queue'));
      await sleep(250);
    }
    await until(() => el.querySelectorAll('ol li').length === 2, 'two polls waiting');
    click(el.querySelectorAll('ol li')[1].querySelector('button[aria-label="Move up"]'));
    await until(
      () => el.querySelector('ol li strong')?.textContent.startsWith('Which port'),
      'reordered on screen',
    );
    const rows = (await call(tok('TR001'), 'GET', S + '/b11/poll-queue')).j.result.rows;
    assert.equal(rows[0].question, 'Which port does HTTPS use?');
    // breakout rooms
    ({ el } = get('rooms'));
    click(btn(el, 'Preview'));
    await until(() => /Student \d/.test(text(el)), 'preview lists students');
    click(btn(el, 'Create rooms'));
    click(btn(w.document.querySelector('.dialog'), 'Create rooms'));
    await until(() => text(el).includes('Attendance'), 'rooms balance table shown');
  });
});

test('live monitor, plan and share, after-class review (trainer) and LMS setup (admin)', async () => {
  await withScreens(async ({ call, tok, sid, room, mountView, text, until, btn, click, w }) => {
    const S = `/api/v1/sessions/${sid}`;
    // admin approves the LMS website through the Connections screen
    const adminView = await mountView('ADM001', 'views/admin/connections.js');
    await until(() => adminView.el.querySelector('textarea'), 'lms form');
    adminView.el.querySelector('textarea').value = 'https://lms.example.ac.ke';
    click(btn(adminView.el, 'Save'));
    await until(
      async () =>
        (await call(tok('ADM001'), 'GET', '/api/v1/b12/lms/config')).j.result.origins.includes(
          'https://lms.example.ac.ke',
        ),
      'config saved on server',
    );

    const c = room('TR001');
    const screens = (await import('../../frontend/js/tools/class-live.js')).default(c);
    const get = v => {
      const s = screens.find(x => x.value === v).build();
      const el = s.el || s;
      w.document.body.append(el);
      return { el, s };
    };

    const mon = get('monitor');
    await until(() => text(mon.el).includes('of 25 students are here'), 'quorum sentence');
    assert.match(text(mon.el), /Staff for the room/);
    assert.match(text(mon.el), /Quiet students/);
    mon.s.stop();

    let { el } = get('plan');
    await until(() => el.querySelectorAll('input[type=checkbox]').length === 3, 'share boxes');
    const [whole, win, tab] = el.querySelectorAll('input[type=checkbox]');
    whole.checked = false;
    tab.checked = false;
    click(btn(el, 'Save'));
    await until(
      async () =>
        JSON.stringify((await call(tok('TR001'), 'GET', S + '/b11/share/policy')).j.result.allowed) ===
        '["window"]',
      'share policy on server',
    );
    el.querySelector('textarea').value = 'Recap, 10\nLab, 40';
    click(btn(el, 'Check the timing'));
    await until(() => text(el).includes('50 of 60 minutes planned'), 'agenda timing');
    click(btn(el, 'Use this agenda'));
    click(btn(w.document.querySelector('.dialog'), 'Use this agenda'));
    await until(
      async () => (await call(tok('TR001'), 'GET', S + '/b12/agenda')).j.items.length === 2,
      'agenda saved',
    );
    const [lt1, lu] = [el.querySelector('input[maxlength="120"]'), el.querySelector('input[type=url]')];
    lt1.value = 'Lesson 1';
    lu.value = 'https://lms.example.ac.ke/l/1';
    click(btn(el, 'Add link'));
    await until(() => text(el).includes('Lesson 1') && text(el).includes('Not checked'), 'link listed');
    lt1.value = 'Other';
    lu.value = 'https://evil.example.com/x';
    click(btn(el, 'Add link'));
    await until(
      () => (w.document.body.textContent || '').includes('not on the approved list'),
      'unapproved website explained',
    );
    click([...el.querySelectorAll('button')].filter(b => b.textContent.trim() === 'Remove').pop());
    await until(() => !text(el).includes('Lesson 1'), 'link removed');

    const rev = get('review');
    await until(
      () => text(rev.el).includes('Competency') && text(rev.el).includes('Why students were late'),
      'review cards',
    );
  });
});
