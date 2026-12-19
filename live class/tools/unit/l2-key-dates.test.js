import test from 'node:test';
import assert from 'node:assert/strict';
import { withServer, tokenFor } from './_h.js';
import { cleanDate } from '../../src/services/l2/l2-012-key-dates.js';
import * as K from '../../frontend/js/learn/lib/key-dates.js';
import { zonedTime, DAY } from '../../frontend/js/learn/lib/time.js';

const Z = 'Africa/Nairobi';
const ctxStub = {
  HttpError: class extends Error {
    constructor(s, m, e) {
      super(m);
      this.status = s;
      this.extra = e;
    }
  },
};
const day = (y, m, d, hh = 9) => zonedTime({ y, m, d, hh }, Z);
const NOW = day(2026, 11, 12, 15);
const item = (over = {}) => ({
  id: 'a',
  title: 'Accounts CAT',
  kind: 'cat',
  at: day(2026, 11, 20),
  note: '',
  done: false,
  ...over,
});

test('cleanDate accepts a good entry and names the field that is wrong', () => {
  const now = Date.now();
  assert.deepEqual(
    cleanDate(ctxStub, { title: ' Final exam ', kind: 'exam', at: now + DAY, note: ' room 4 ' }, {}, now),
    { title: 'Final exam', kind: 'exam', at: now + DAY, note: 'room 4' },
  );
  const bad = body => {
    try {
      cleanDate(ctxStub, body, {}, now);
    } catch (e) {
      return [e.extra.field, e.extra.why];
    }
    return null;
  };
  assert.deepEqual(bad({ title: '', kind: 'exam', at: now }), ['title', 'required']);
  assert.deepEqual(bad({ title: 'x'.repeat(81), kind: 'exam', at: now }), ['title', 'too_long']);
  assert.deepEqual(bad({ title: 'x', kind: 'party', at: now }), ['kind', 'unknown']);
  assert.deepEqual(bad({ title: 'x', kind: 'exam', at: 'soon' }), ['at', 'required']);
  assert.deepEqual(bad({ title: 'x', kind: 'exam', at: now + 800 * DAY }), ['at', 'out_of_range']);
  assert.deepEqual(bad({ title: 'x', kind: 'exam', at: now - 400 * DAY }), ['at', 'out_of_range']);
  assert.deepEqual(bad({ title: 'x', kind: 'exam', at: now, note: 'n'.repeat(301) }), ['note', 'too_long']);
});

test('a partial update only checks the fields that are sent', () => {
  const now = Date.now();
  assert.deepEqual(cleanDate(ctxStub, { done: true }, { partial: true }, now), { done: true });
  assert.throws(() => cleanDate(ctxStub, { done: 'yes' }, { partial: true }, now), /invalid_date_entry/);
  assert.deepEqual(cleanDate(ctxStub, {}, { partial: true }, now), {});
});

test('L2-012 create, list in date order, update, mark done, delete', () =>
  withServer(async (ctx, api) => {
    const tok = tokenFor(ctx, 'ST001');
    const t = Date.now();
    let r = await api(tok, 'POST', '/api/v1/learner/dates', {
      title: 'Law exam',
      kind: 'exam',
      at: t + 10 * DAY,
    });
    assert.equal(r.s, 200, JSON.stringify(r.j));
    const exam = r.j;
    r = await api(tok, 'POST', '/api/v1/learner/dates', {
      title: 'Essay due',
      kind: 'assignment',
      at: t + 2 * DAY,
      note: 'two pages',
    });
    const essay = r.j;
    r = await api(tok, 'GET', '/api/v1/learner/dates');
    assert.deepEqual(
      r.j.dates.map(d => d.title),
      ['Essay due', 'Law exam'],
    );
    assert.equal(r.j.dates[0].note, 'two pages');
    r = await api(tok, 'PUT', `/api/v1/learner/dates/${essay.id}`, { done: true });
    assert.equal(r.j.done, true);
    assert.equal(r.j.title, 'Essay due');
    r = await api(tok, 'PUT', `/api/v1/learner/dates/${exam.id}`, {
      title: 'Law exam (paper 1)',
      at: t + 11 * DAY,
    });
    assert.equal(r.j.title, 'Law exam (paper 1)');
    r = await api(tok, 'DELETE', `/api/v1/learner/dates/${exam.id}`);
    assert.equal(r.j.deleted, true);
    r = await api(tok, 'GET', '/api/v1/learner/dates');
    assert.equal(r.j.dates.length, 1);
  }));

test('L2-012 dates are private: another learner cannot see, change or delete them, and bad entries are refused', () =>
  withServer(async (ctx, api) => {
    const a = tokenFor(ctx, 'ST001');
    const b = tokenFor(ctx, 'ST002');
    const made = (
      await api(a, 'POST', '/api/v1/learner/dates', { title: 'Mine', kind: 'other', at: Date.now() + DAY })
    ).j;
    assert.equal((await api(b, 'GET', '/api/v1/learner/dates')).j.dates.length, 0);
    assert.equal((await api(b, 'PUT', `/api/v1/learner/dates/${made.id}`, { done: true })).s, 404);
    assert.equal((await api(b, 'DELETE', `/api/v1/learner/dates/${made.id}`)).s, 404);
    assert.equal(
      (await api(a, 'POST', '/api/v1/learner/dates', { title: '', kind: 'exam', at: Date.now() })).s,
      400,
    );
    assert.equal(
      (await api(tokenFor(ctx, 'TR001'), 'GET', '/api/v1/learner/dates')).s === 200,
      false,
      'learners only',
    );
  }));

test('L2-012 a learner can keep at most one hundred dates', () =>
  withServer(async (ctx, api) => {
    const tok = tokenFor(ctx, 'ST001');
    const user = ctx.identity.ensure('ST001');
    for (let i = 0; i < 100; i++)
      ctx.db.t('l2_dates').insert({
        userId: user.id,
        title: 'd' + i,
        kind: 'other',
        at: Date.now() + DAY,
        note: '',
        done: false,
      });
    const r = await api(tok, 'POST', '/api/v1/learner/dates', {
      title: 'one more',
      kind: 'other',
      at: Date.now() + DAY,
    });
    assert.equal(r.s, 409);
  }));

test('daysUntil counts calendar days in the college zone, not 24-hour blocks', () => {
  assert.equal(
    K.daysUntil(day(2026, 11, 13, 7), NOW, Z),
    1,
    'tomorrow early morning is one day away even though it is under 24 hours',
  );
  assert.equal(K.daysUntil(day(2026, 11, 12, 8), NOW, Z), 0);
  assert.equal(K.daysUntil(day(2026, 11, 10), NOW, Z), -2);
});

test('urgency: done, overdue, today, soon, week, later', () => {
  const u = over => K.urgency(item(over), NOW, Z);
  assert.equal(u({ done: true }), 'done');
  assert.equal(u({ at: day(2026, 11, 10) }), 'overdue');
  assert.equal(u({ at: day(2026, 11, 12, 18) }), 'today');
  assert.equal(u({ at: day(2026, 11, 12, 8) }), 'today', 'earlier today is today, not overdue');
  assert.equal(u({ at: day(2026, 11, 14) }), 'soon');
  assert.equal(u({ at: day(2026, 11, 18) }), 'week');
  assert.equal(u({ at: day(2026, 12, 25) }), 'later');
});

test('countdown wording grows from days to weeks to months', () => {
  const l = at => K.countdownLabel(item({ at }), NOW, Z);
  assert.equal(l(day(2026, 11, 12)), 'Today');
  assert.equal(l(day(2026, 11, 13)), 'Tomorrow');
  assert.equal(l(day(2026, 11, 11)), 'Yesterday');
  assert.equal(l(day(2026, 11, 9)), '3 days ago');
  assert.equal(l(day(2026, 11, 20)), 'In 8 days');
  assert.equal(l(day(2026, 12, 10)), 'In 4 weeks');
  assert.equal(l(day(2027, 3, 12)), 'In 4 months');
  assert.equal(K.countdownLabel(item({ done: true }), NOW, Z), 'Done');
});

test('grouping puts overdue first, merges soon into this week, and sends finished items last', () => {
  const list = [
    item({ id: '1', at: day(2026, 12, 30) }),
    item({ id: '2', at: day(2026, 11, 9) }),
    item({ id: '3', at: day(2026, 11, 14) }),
    item({ id: '4', done: true }),
    item({ id: '5', at: day(2026, 11, 12, 18) }),
    item({ id: '6', at: day(2026, 11, 18) }),
  ];
  const g = K.groupDates(list, NOW, Z);
  assert.deepEqual(
    g.map(x => [x.id, x.items.map(i => i.id)]),
    [
      ['overdue', ['2']],
      ['today', ['5']],
      ['week', ['3', '6']],
      ['later', ['1']],
      ['done', ['4']],
    ],
  );
  assert.deepEqual(K.groupDates([], NOW, Z), []);
});

test('nextUp lists only upcoming, unfinished dates in order', () => {
  const list = [
    item({ id: 'a', at: day(2026, 11, 25) }),
    item({ id: 'b', at: day(2026, 11, 14) }),
    item({ id: 'c', at: day(2026, 11, 1) }),
    item({ id: 'd', at: day(2026, 11, 13), done: true }),
    item({ id: 'e', at: day(2026, 12, 1) }),
  ];
  assert.deepEqual(
    K.nextUp(list, NOW, Z).map(i => i.id),
    ['b', 'a', 'e'],
  );
  assert.deepEqual(
    K.nextUp(list, NOW, Z, 1).map(i => i.id),
    ['b'],
  );
});

test('combine reads a typed date and time in the college zone and rejects nonsense', () => {
  const zt = p => zonedTime(p, Z);
  assert.equal(K.combine('2026-11-20', '14:30', zt), day(2026, 11, 20, 14) + 30 * 60000);
  assert.equal(K.combine('2026-11-20', '', zt), day(2026, 11, 20, 9));
  assert.equal(K.combine('20-11-2026', '09:00', zt), null);
  assert.equal(K.combine('2026-11-20', '25:00', zt), null);
  assert.equal(K.combine('', '09:00', zt), null);
});

test('validateDraft lists every problem in plain words', () => {
  assert.deepEqual(K.validateDraft({ title: 'Exam', kind: 'exam', at: NOW + DAY }, NOW), []);
  assert.deepEqual(K.validateDraft({ title: ' ', kind: 'x', at: NaN }, NOW), [
    'Give it a name.',
    'Choose what kind of date it is.',
    'Choose a valid date and time.',
  ]);
  assert.deepEqual(K.validateDraft({ title: 'e', kind: 'exam', at: NOW - 400 * DAY }, NOW), [
    'That date is more than a year ago.',
  ]);
  assert.deepEqual(K.validateDraft({ title: 'e', kind: 'exam', at: NOW + 800 * DAY }, NOW), [
    'That date is more than two years away.',
  ]);
  assert.match(K.validateDraft({ title: 'x'.repeat(81), kind: 'exam', at: NOW }, NOW)[0], /under 80/);
});

test('paceLine speaks about the nearest exam or CAT only', () => {
  assert.equal(K.paceLine([item({ kind: 'assignment' })], NOW, Z), null);
  assert.equal(
    K.paceLine([item({ title: 'Law exam', kind: 'exam', at: day(2026, 11, 12, 18) })], NOW, Z),
    'Law exam is today. Good luck.',
  );
  assert.match(
    K.paceLine([item({ title: 'Law exam', kind: 'exam', at: day(2026, 11, 26) })], NOW, Z),
    /^Law exam is in 14 days\. That is about 10 study days/,
  );
  assert.match(
    K.paceLine([item({ title: 'Final', kind: 'exam', at: day(2027, 3, 1) })], NOW, Z),
    /weeks away/,
  );
  assert.match(K.paceLine([item({ title: 'X', kind: 'cat', at: day(2026, 11, 13) })], NOW, Z), /in 1 day\./);
});

test('countdownParts gives a translatable template and its number', () => {
  const p = at => K.countdownParts(item({ at }), NOW, Z);
  assert.deepEqual(p(day(2026, 11, 20)), { text: 'In {n} days', n: 8 });
  assert.deepEqual(p(day(2026, 11, 9)), { text: '{n} days ago', n: 3 });
  assert.deepEqual(p(day(2026, 12, 10)), { text: 'In {n} weeks', n: 4 });
  assert.deepEqual(p(day(2026, 11, 13)), { text: 'Tomorrow' });
  assert.deepEqual(K.countdownParts(item({ done: true }), NOW, Z), { text: 'Done' });
});
