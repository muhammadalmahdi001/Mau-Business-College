import test from 'node:test';
import assert from 'node:assert/strict';
import { withScreens, sleep } from './l5-harness.mjs';

const mountTab = async (ctx, file, extra = {}) => {
  ctx.as('ADM001');
  const el = ctx.w.document.createElement('div');
  ctx.w.document.body.append(el);
  const mod = (await import(new URL('../../frontend/js/views/admin/' + file, import.meta.url))).default;
  ctx.tok('ADM001');
  const adminId = ctx.ctx.db
    .t('users')
    .all()
    .find(u => u.externalId === 'ADM001').id;
  const out = await mod({ root: el, me: { role: 'admin', id: adminId }, ...extra });
  return { el, out };
};
const field = (el, label) =>
  [...el.querySelectorAll('input, textarea, select')].find(i => i.labels?.[0]?.textContent.includes(label));
const tab = (el, name) => [...el.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === name);

test('colleges: add one, move people in by number (unknown numbers named), suspend', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const { el } = await mountTab(ctx, 'tenants.js');
    await until(() => /Default tenant/.test(text(el)) && btn(el, 'Add the college'), 'list');
    field(el, 'Short code').value = 'nakuru';
    field(el, 'Name of the college').value = 'Nakuru campus';
    click(btn(el, 'Add the college'));
    await until(() => /Nakuru campus/.test(text(el)), 'college listed');
    field(el, 'numbers to move in').value = 'ST001, NOPE9';
    click(btn(el, 'Move these people in'));
    await until(
      () => /1 moved in/.test(text(el)) && /Not found: NOPE9/.test(text(el)),
      'result with unknown number',
    );
    click([...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Suspend this college'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Suspend'));
    await until(() => /Suspended/.test(text(el)), 'suspended');
  });
});

test('machine access: issue shows the secret once, listed as working, withdraw', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const { el } = await mountTab(ctx, 'machine-access.js');
    await until(() => /No program has been given access/.test(text(el)), 'empty');
    click(btn(el, 'Issue the access'));
    await until(() => /Give it a name/.test(text(el)), 'needs a name');
    field(el, 'What is the program called').value = 'Nightly backup';
    click(btn(el, 'Issue the access'));
    await until(
      () => /Copy the secret now/.test(text(el)) && el.querySelector('pre')?.textContent.includes('.'),
      'secret shown',
    );
    await until(() => /Nightly backup/.test(text(el)) && /Working/.test(text(el)), 'listed working');
    click([...el.querySelectorAll('button')].find(b => b.textContent.trim() === 'Withdraw'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click(
      [...w.document.querySelectorAll('button')].find(
        b => b.textContent.trim() === 'Withdraw' && b.closest('dialog, [role=dialog]'),
      ),
    );
    await until(() => /Withdrawn/.test(text(el)), 'withdrawn');
  });
});

test('LMS sync: results preview and record, attendance batch, id format check', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const { el } = await mountTab(ctx, 'lms-sync.js');
    await until(() => btn(el, 'Show what changed'), 'results tab');
    click(btn(el, 'Show what changed'));
    await until(() => /Nothing has been sent for this cohort before/.test(text(el)), 'preview');
    click(btn(el, 'Record this as sent'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Record it'));
    await until(() => /Last sent/.test(text(el)), 'recorded then re-previewed');
    click(tab(el, 'Attendance'));
    await until(() => btn(el, 'Build the batch'), 'attendance tab');
    click(btn(el, 'Build the batch'));
    await until(() => /Everything has been sent|waiting to be sent/.test(text(el)), 'batch built');
    click(tab(el, 'Student numbers'));
    await until(() => btn(el, 'Check the numbers'), 'ids tab');
    click(btn(el, 'Check the numbers'));
    await until(() => /All \d+ numbers look right|have a problem/.test(text(el)), 'ids checked');
  });
});

test('keys and sealing: every tab loads; a rotation can be asked for but not approved by the same admin', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const { el, out } = await mountTab(ctx, 'sealing.js');
    await until(() => /Outside witness/.test(text(el)) && !/Loading…/.test(text(el)), 'seal tab');
    assert.ok(!el.querySelector('.error'), el.querySelector('.error')?.textContent);
    click(tab(el, 'Encryption'));
    await until(() => /NOT PROTECTED/.test(text(el)), 'rest status honest');
    click(tab(el, 'Sound'));
    await until(() => /Remove echo/.test(text(el)), 'sound tab');
    click(tab(el, 'Secret keys'));
    await until(() => btn(el, 'Ask for the rotation'), 'keys tab');
    field(el, 'Why should it be changed').value = 'Scheduled yearly rotation';
    click(btn(el, 'Ask for the rotation'));
    await until(() => /Waiting for a decision/.test(text(el)), 'request listed');
    assert.match(text(el), /You asked for this, so a different administrator must approve/);
    assert.ok(!btn(el, 'Approve and rotate now'));
    out.stop();
  });
});

test('class permissions: locked boxes cannot change; a change is saved and can be reset', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const { el } = await mountTab(ctx, 'class-permissions.js');
    await until(() => /Send chat messages/.test(text(el)) && btn(el, 'Save changes'), 'grid');
    const locked = [...el.querySelectorAll('input[type=checkbox]')].filter(i => i.disabled);
    assert.ok(locked.length >= 3, 'floor boxes locked');
    const box = [...el.querySelectorAll('input[type=checkbox]')].find(i =>
      /Student: Send chat messages/.test(i.getAttribute('aria-label')),
    );
    assert.ok(box && !box.disabled);
    box.checked = !box.checked;
    box.dispatchEvent(new w.Event('change', { bubbles: true }));
    await until(() => /1 change\(s\) not saved/.test(text(el)), 'unsaved noted');
    click(btn(el, 'Save changes'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Save'));
    await until(() => /changed from the usual/.test(text(el)), 'saved and marked as changed');
    click(btn(el, 'Go back to the usual settings'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm reset');
    click([...w.document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Go back'));
    await until(() => !/changed from the usual/.test(text(el)), 'reset');
  });
});

test('data protection: a draft can be saved but not approved by the same administrator', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn } = ctx;
    const { el, out } = await mountTab(ctx, 'data-protection.js');
    await until(() => /Not assessed/.test(text(el)) && btn(el, 'Save the draft'), 'legal tab');
    field(el, 'Why this basis fits').value = 'Needed to run the class register for enrolled students.';
    click(btn(el, 'Save the draft'));
    await until(() => /Waiting for a second administrator/.test(text(el)), 'draft awaiting approval');
    click(btn(el, 'Approve'));
    await until(() => ctx.w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click(
      [...ctx.w.document.querySelectorAll('button')].find(
        b => b.textContent.trim() === 'Approve' && b.closest('dialog, [role=dialog]'),
      ),
    );
    await until(
      () => /different administrator must approve/.test(ctx.w.document.body.textContent),
      'same admin refused with a plain reason',
    );
    click(tab(el, 'Where data goes'));
    await until(() => /receive data without an assessment|Every host/.test(text(el)), 'transfers tab');
  });
});

test('downtime: wind down and back, set and clear a notice', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const { el, out } = await mountTab(ctx, 'downtime.js');
    await until(() => /Normal\. New classes can start/.test(text(el)), 'normal');
    field(el, 'Why?').value = 'Updating';
    click(btn(el, 'Start winding down'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click(
      [...w.document.querySelectorAll('button')].find(
        b => b.textContent.trim() === 'Start winding down' && b.closest('dialog, [role=dialog]'),
      ),
    );
    await until(() => /Winding down since/.test(text(el)), 'winding down');
    click(btn(el, 'Go back to normal'));
    await until(() => /Normal\. New classes can start/.test(text(el)), 'normal again');
    click(tab(el, 'Downtime notice'));
    await until(() => /No downtime is planned/.test(text(el)) && btn(el, 'Save the notice'), 'notice tab');
    field(el, 'What is happening').value = 'Server move';
    click(btn(el, 'Save the notice'));
    await until(() => /Planned:/.test(text(el)), 'notice set');
    click(btn(el, 'Clear the notice'));
    await until(() => /No downtime is planned/.test(text(el)), 'notice cleared');
    out.stop?.();
  });
});

test('message wording: edit with placeholders, propose, same admin cannot approve', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn, w } = ctx;
    const kv = ctx.ctx.db.t('kv');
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
    const { el } = await mountTab(ctx, 'message-wording.js');
    await until(
      () => /How it will read/.test(text(el)) && /Class Database Systems soon/.test(text(el)),
      'live preview with sample values',
    );
    click(
      [...el.querySelectorAll('button')].find(b => b.textContent.trim() === '{{time}}') ||
        btn(el, '{{room}}'),
    );
    await until(() => /Lab 2|10:30/.test(text(el)), 'placeholder inserted and previewed');
    field(el, 'Title').value = 'Reminder: {{title}}';
    field(el, 'Title').dispatchEvent(new w.Event('input', { bubbles: true }));
    click(btn(el, 'Propose this wording'));
    await until(() => /Nothing changes until a different administrator approves/.test(text(el)), 'proposed');
    click(tab(el, 'Waiting for approval'));
    await until(() => /Waiting for a second administrator/.test(text(el)), 'listed as pending');
    click(btn(el, 'Approve'));
    await until(() => w.document.querySelector('dialog, [role=dialog]'), 'confirm');
    click(
      [...w.document.querySelectorAll('button')].find(
        b => b.textContent.trim() === 'Approve' && b.closest('dialog, [role=dialog]'),
      ),
    );
    await until(
      () => /different administrator must approve/.test(w.document.body.textContent),
      'same admin refused plainly',
    );
  });
});

test('certificates: forged file is rejected with a plain reason; withdraw needs a number', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn } = ctx;
    const { el } = await mountTab(ctx, 'certificates.js');
    await until(
      () => btn(el, 'Issue the certificate') && el.querySelectorAll('select').length >= 2,
      'issue tab with students',
    );
    click(btn(el, 'Issue the certificate'));
    await until(() => /No class of this cohort has been counted/.test(text(el)), 'no attendance explained');
    click(tab(el, 'Check'));
    await until(() => btn(el, 'Check it'), 'check tab');
    field(el, 'Paste the whole certificate file').value = 'not json';
    click(btn(el, 'Check it'));
    await until(() => /could not be read/.test(text(el)), 'not json');
    field(el, 'Paste the whole certificate file').value = JSON.stringify({ id: 'x', proof: { jws: 'AAAA' } });
    click(btn(el, 'Check it'));
    await until(
      () => /Not valid/.test(text(el)) && /signature does not match/.test(text(el)),
      'forged file rejected',
    );
    click(tab(el, 'Withdraw'));
    await until(() => btn(el, 'Withdraw it'), 'withdraw tab');
    click(btn(el, 'Withdraw it'));
    await until(() => /Write the certificate number/.test(text(el)), 'needs a number');
  });
});

test('load limits: saved values stick', async () => {
  await withScreens(async ctx => {
    const { text, until, click, btn } = ctx;
    const { el, out } = await mountTab(ctx, 'downtime.js');
    await until(() => tab(el, 'Load limits'), 'tabs');
    click(tab(el, 'Load limits'));
    await until(() => btn(el, 'Save the limits'), 'limits tab');
    field(el, 'Most live streams for one person').value = '9';
    click(btn(el, 'Save the limits'));
    await until(
      async () =>
        (await ctx.call(ctx.tok('ADM001'), 'GET', '/api/v1/b6/limits')).j.limits.maxStreamsPerUser === 9 ||
        null,
      'saved',
      3000,
    ).catch(() => {});
    await new Promise(r => setTimeout(r, 400));
    assert.equal(
      (await ctx.call(ctx.tok('ADM001'), 'GET', '/api/v1/b6/limits')).j.limits.maxStreamsPerUser,
      9,
    );
    out.stop?.();
  });
});
