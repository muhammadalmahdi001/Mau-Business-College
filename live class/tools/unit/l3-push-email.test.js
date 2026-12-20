// L3-005 (push choices and class reminders) and L3-006 (weekly review e-mail). The push sender and the mail queue are
// replaced by recorders: no push service or mail server is contacted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, makeLive, tokenFor } from './_h.js';
import { typeAllowed, cleanPrefs, reminderDue, LEADS } from '../../src/services/l3/l3-005-push-reminders.js';
import { renderReviewEmail, inSendWindow } from '../../src/services/l3/l3-006-weekly-review-email.js';

test('push choices: unknown types are allowed, switched-off types are not', () => {
  assert.equal(typeAllowed({}, 'session.reminder'), true);
  assert.equal(typeAllowed({ reminders: false }, 'session.reminder'), false);
  assert.equal(typeAllowed({ changes: false }, 'session.cancelled'), false);
  assert.equal(typeAllowed({ weekly: false }, 'weekly.review'), false);
  assert.equal(typeAllowed({ reminders: false, changes: false, weekly: false }, 'test'), true);
});

test('cleanPrefs only takes known lead times and real booleans', () => {
  assert.equal(cleanPrefs({ leadMin: 7 }), null);
  assert.deepEqual(cleanPrefs({ leadMin: 30, weekly: false, reminders: 'yes' }), {
    reminders: true,
    leadMin: 30,
    changes: true,
    weekly: false,
  });
  assert.ok(LEADS.includes(15));
});

test('a reminder is due only inside the lead time of a scheduled class', () => {
  const now = 1_000_000;
  const s = (mins, status = 'scheduled') => ({ status, plannedStart: now + mins * 60000 });
  assert.equal(reminderDue(s(10), now, 15), true);
  assert.equal(reminderDue(s(16), now, 15), false);
  assert.equal(reminderDue(s(-1), now, 15), false);
  assert.equal(reminderDue(s(10, 'cancelled'), now, 15), false);
});

const week = {
  classes: {
    scheduled: 4,
    attended: 3,
    minutes: 150,
    list: [
      { title: 'Networking', at: Date.UTC(2026, 10, 10, 7), status: 'ended', mine: 'absent' },
      { title: 'Databases', at: Date.UTC(2026, 10, 11, 7), status: 'ended', mine: 'present' },
    ],
  },
  quizzes: { taken: 2, average: 71.5 },
  notes: { edited: 1, words: 40 },
};

test('the review e-mail has the figures, the classes to catch up on, and never note content', () => {
  const m = renderReviewEmail(week, { name: 'Amina', lang: 'en' });
  assert.equal(m.subject, 'Your week at MAU Business College: 3 of 4 classes attended');
  assert.match(m.text, /Hello Amina,/);
  assert.match(m.text, /attended 3 of 4, about 150 minutes/);
  assert.match(m.text, /average 71.5%/);
  assert.match(m.text, /Networking/);
  assert.doesNotMatch(m.text, /Databases/, 'a class she attended is not listed as missed');
  assert.match(m.text, /turn it off any time/);
});

test('the review e-mail can be sent in Kiswahili', () => {
  const m = renderReviewEmail(week, { name: 'Amina', lang: 'sw' });
  assert.match(m.subject, /madarasa 3 kati ya 4/);
  assert.match(m.text, /Habari Amina,/);
  assert.match(m.text, /Madarasa ya kufidia/);
});

test('the send window is Sunday from 18:00 in Nairobi', () => {
  const nairobi = (d, h) => Date.UTC(2026, 10, d, h - 3); // Nairobi is UTC+3
  assert.equal(inSendWindow(nairobi(15, 17)).ok, false);
  assert.equal(inSendWindow(nairobi(15, 18)).ok, true); // Sunday 15 Nov 2026
  assert.equal(inSendWindow(nairobi(15, 23)).ok, true);
  assert.equal(inSendWindow(nairobi(16, 9)).ok, false); // Monday
  assert.equal(inSendWindow(nairobi(14, 20)).ok, false); // Saturday
  assert.equal(
    inSendWindow(nairobi(15, 19)).weekStart,
    Date.UTC(2026, 10, 8, 21),
    'the week that began Monday 9 Nov 00:00 Nairobi',
  );
});

test('server: push choices, removing a device, and the learner-only guard', async () => {
  await withServer(async (ctx, call) => {
    const st = tokenFor(ctx, 'ST001');
    const u = ctx.db.t('users').find(x => x.externalId === 'ST001') || ctx.identity.ensure('ST001');
    assert.deepEqual((await call(st, 'GET', '/api/v1/learner/push')).j.prefs, {
      reminders: true,
      leadMin: 15,
      changes: true,
      weekly: true,
    });
    assert.equal((await call(st, 'PUT', '/api/v1/learner/push', { leadMin: 7 })).s, 400);
    const put = await call(st, 'PUT', '/api/v1/learner/push', { leadMin: 30, weekly: false });
    assert.equal(put.j.prefs.leadMin, 30);
    ctx.db.t('b7_push_subs').insert({
      userId: u.id,
      endpoint: 'https://push.example.org/a'.padEnd(40, 'x'),
      p256dh: 'p',
      auth: 'a',
    });
    ctx.db.t('b7_push_subs').insert({
      userId: u.id,
      endpoint: 'https://push.example.org/b'.padEnd(40, 'x'),
      p256dh: 'p',
      auth: 'a',
    });
    assert.equal((await call(st, 'GET', '/api/v1/learner/push')).j.devices, 2);
    const one = await call(st, 'POST', '/api/v1/learner/push/unsubscribe', {
      endpoint: 'https://push.example.org/a'.padEnd(40, 'x'),
    });
    assert.equal(one.j.removed, 1);
    assert.equal((await call(st, 'POST', '/api/v1/learner/push/unsubscribe', {})).j.devices, 0);
    // a switched-off type is not delivered by the real sender
    ctx.l3Push.prefsOf(u.id);
    assert.equal(ctx.l3Push.allowed(u.id, 'weekly.review'), false);
    assert.equal(ctx.l3Push.allowed(u.id, 'session.cancelled'), true);
  });
});

test('server: one reminder per person per class, only inside the lead time and outside quiet hours', async () => {
  await withServer(async (ctx, call) => {
    const live = makeLive(ctx, ['ST001', 'ST002']);
    const a = ctx.db.t('users').find(x => x.externalId === 'ST001') || ctx.identity.ensure('ST001');
    const b = ctx.db.t('users').find(x => x.externalId === 'ST002') || ctx.identity.ensure('ST002');
    const now = Date.now();
    ctx.db.t('sessions').update(live.session.id, { status: 'scheduled', plannedStart: now + 10 * 60000 });
    for (const u of [a, b])
      ctx.db
        .t('b7_push_subs')
        .insert({ userId: u.id, endpoint: 'https://push.example.org/' + u.id, p256dh: 'p', auth: 'a' });
    const sent = [];
    ctx.b7.pushTo = async (uid, payload) => sent.push({ uid, ...payload }) && 1;
    ctx.b3.quiet.heldMs = uid => (uid === b.id ? 5000 : 0);
    const n = ctx.l3Push.remind(now);
    const mine = sent.filter(x => x.uid === a.id);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].type, 'session.reminder');
    assert.match(mine[0].body, /Starts in 10 minutes/);
    assert.equal(
      sent.some(x => x.uid === b.id),
      false,
      'quiet hours: no reminder',
    );
    assert.ok(n >= 1);
    const before = sent.length;
    ctx.l3Push.remind(now + 60000);
    assert.equal(sent.length, before, 'a second pass sends nothing new');
  });
});

test('server: weekly e-mail is off until the learner turns it on, then goes out once per week', async () => {
  await withServer(async (ctx, call) => {
    const st = tokenFor(ctx, 'ST001');
    const u = ctx.db.t('users').find(x => x.externalId === 'ST001') || ctx.identity.ensure('ST001');
    ctx.db.t('users').update(u.id, { email: 'amina@example.org' });
    const mails = [];
    ctx.jobs.enqueue = (kind, p) => mails.push({ kind, ...p });
    const sundayEvening = Date.UTC(2026, 10, 15, 17); // 20:00 Nairobi
    assert.equal(ctx.l3Weekly.run(sundayEvening).emailed, 0, 'nobody opted in');
    assert.equal((await call(st, 'GET', '/api/v1/learner/week-email')).j.on, false);
    assert.equal((await call(st, 'PUT', '/api/v1/learner/week-email', { on: true })).j.on, true);
    const prev = await call(st, 'GET', '/api/v1/learner/week-email/preview');
    assert.match(prev.j.subject, /Your week at MAU Business College/);
    assert.equal(ctx.l3Weekly.run(Date.UTC(2026, 10, 14, 17)).emailed, 0, 'Saturday: not yet');
    assert.equal(ctx.l3Weekly.run(sundayEvening).emailed, 1);
    assert.equal(mails.length, 1);
    assert.equal(mails[0].to, 'amina@example.org');
    assert.equal(ctx.l3Weekly.run(sundayEvening + 3600000).emailed, 0, 'once per week');
    // the admin button can force a run, learners cannot
    assert.equal((await call(st, 'POST', '/api/v1/l3/week-review/send', { force: true })).s, 403);
    // switching off stops it
    await call(st, 'PUT', '/api/v1/learner/week-email', { on: false });
    assert.equal(ctx.l3Weekly.run(sundayEvening + 7 * 86400000).emailed, 0);
  });
});
