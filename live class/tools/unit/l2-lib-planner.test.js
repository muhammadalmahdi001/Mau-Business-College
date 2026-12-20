// Pure planner, time, reminder and eligibility logic used by the learner screens.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../frontend/js/learn/lib/time.js';
import * as P from '../../frontend/js/learn/lib/planner.js';
import {
  planReminders,
  createReminderScheduler,
  reminderText,
} from '../../frontend/js/learn/lib/reminders.js';
import * as E from '../../frontend/js/learn/lib/eligibility.js';

const Z = 'Africa/Nairobi';
const at = (y, m, d, hh = 0, mm = 0) => T.zonedTime({ y, m, d, hh, mm }, Z);
const sess = (id, start, mins = 60, extra = {}) => ({
  id,
  title: 'Class ' + id,
  plannedStart: start,
  plannedEnd: start + mins * 60000,
  status: 'scheduled',
  ...extra,
});

test('zonedTime and zonedParts round-trip in the college zone', () => {
  const ts = at(2026, 11, 11, 9, 30);
  assert.deepEqual(T.zonedParts(ts, Z), { y: 2026, m: 11, d: 11, hh: 9, mm: 30, ss: 0, wd: 3 });
  assert.equal(T.zoneOffsetMin(ts, Z), 180);
  assert.equal(T.fmtClock(ts, Z), '09:30');
  assert.equal(T.dayKey(ts, Z), '2026-11-11');
});

test('a late-evening UTC time falls on the next day in Nairobi', () => {
  const ts = Date.UTC(2026, 10, 11, 22, 30);
  assert.equal(T.dayKey(ts, Z), '2026-11-12');
  assert.equal(T.startOfDay(ts, Z), at(2026, 11, 12));
});

test('weekStart goes back to Monday by default and Sunday when asked', () => {
  const wed = at(2026, 11, 11, 15);
  assert.equal(T.dayKey(T.weekStart(wed, Z), Z), '2026-11-09');
  assert.equal(T.dayKey(T.weekStart(wed, Z, 0), Z), '2026-11-08');
});

test('addDays keeps the wall-clock time across a daylight-saving change', () => {
  const ny = 'America/New_York';
  const before = T.zonedTime({ y: 2026, m: 3, d: 7, hh: 9 }, ny);
  const after = T.addDays(before, 2, ny);
  assert.equal(T.zonedParts(after, ny).hh, 9);
  assert.equal(after - before, 2 * 86400000 - 3600000);
});

test('countdownText reads in plain words', () => {
  assert.equal(T.countdownText(30 * 1000), 'in under a minute');
  assert.equal(T.countdownText(12 * 60000), 'in 12 min');
  assert.equal(T.countdownText(125 * 60000), 'in 2 h 5 min');
  assert.equal(T.countdownText(3 * 3600000), 'in 3 h');
  assert.equal(T.countdownText(3 * 86400000), 'in 3 days');
  assert.equal(T.countdownText(-4 * 60000), '4 min ago');
  assert.equal(T.countdownText(-5000), 'just now');
});

test('fmtStamp and parseStamp agree', () => {
  assert.equal(T.fmtStamp(65), '1:05');
  assert.equal(T.fmtStamp(3725), '1:02:05');
  assert.equal(T.parseStamp('1:02:05'), 3725);
  assert.equal(T.parseStamp('1:05'), 65);
  assert.equal(T.parseStamp('1:75'), null);
  assert.equal(T.parseStamp('abc'), null);
});

test('monthGrid covers the month in whole weeks and marks today', () => {
  const now = at(2026, 11, 11, 10);
  const grid = P.monthGrid(now, Z, now);
  assert.ok(grid.length >= 5 && grid.length <= 6);
  assert.ok(grid.every(w => w.length === 7));
  assert.equal(T.zonedParts(grid[0][0].ts, Z).wd, 1);
  assert.equal(grid.flat().filter(c => c.isToday).length, 1);
  assert.equal(grid.flat().filter(c => c.inMonth).length, 30);
});

test('shiftMonth moves by whole months across a year end', () => {
  const dec = at(2026, 12, 15);
  assert.equal(T.zonedParts(P.shiftMonth(dec, 1, Z), Z).m, 1);
  assert.equal(T.zonedParts(P.shiftMonth(dec, 1, Z), Z).y, 2027);
  assert.equal(T.zonedParts(P.shiftMonth(dec, -12, Z), Z).y, 2025);
});

test('findClashes reports overlaps both ways and ignores cancelled classes', () => {
  const a = sess('a', at(2026, 11, 11, 9), 120);
  const b = sess('b', at(2026, 11, 11, 10), 60);
  const c = sess('c', at(2026, 11, 11, 11), 60);
  const d = sess('d', at(2026, 11, 11, 9, 30), 30, { status: 'cancelled' });
  const out = P.findClashes([a, b, c, d]);
  assert.deepEqual(out.get('a'), ['b']);
  assert.deepEqual(out.get('b'), ['a']);
  assert.equal(out.has('c'), false, 'ends at 11:00 as c starts: back to back is not a clash');
  assert.equal(out.has('d'), false);
});

test('layoutDay puts overlapping classes in separate columns and lone classes in one', () => {
  const a = sess('a', at(2026, 11, 11, 9), 120);
  const b = sess('b', at(2026, 11, 11, 10), 60);
  const c = sess('c', at(2026, 11, 11, 14), 60);
  const out = P.layoutDay([c, b, a], { startHour: 8, endHour: 16, zone: Z });
  const by = Object.fromEntries(out.map(x => [x.session.id, x]));
  assert.equal(by.a.cols, 2);
  assert.notEqual(by.a.col, by.b.col);
  assert.equal(by.c.cols, 1);
  assert.equal(Math.round(by.a.top), 13);
  assert.equal(Math.round(by.a.height), 25);
});

test('visibleHours widens to fit early and late classes', () => {
  assert.deepEqual(P.visibleHours([], Z), { startHour: 8, endHour: 17 });
  const s = [sess('a', at(2026, 11, 11, 6, 30), 60), sess('b', at(2026, 11, 11, 18), 90)];
  assert.deepEqual(P.visibleHours(s, Z), { startHour: 6, endHour: 20 });
});

test('nextSession skips ended and cancelled classes', () => {
  const now = at(2026, 11, 11, 10);
  const list = [
    sess('x', now - 3600000, 30, { status: 'ended' }),
    sess('y', now + 3600000, 60, { status: 'cancelled' }),
    sess('z', now + 7200000),
  ];
  assert.equal(P.nextSession(list, now).id, 'z');
  assert.equal(P.nextSession([], now), null);
});

test('toIcs escapes text, folds long lines at 75 octets and writes an alarm', () => {
  const s = sess('s1', Date.UTC(2026, 10, 12, 6, 0), 90, {
    title:
      'Accounts, Ledgers; and a very long title that is certain to need folding because it exceeds seventy-five characters',
  });
  const ics = P.toIcs([s, sess('gone', Date.UTC(2026, 10, 13), 60, { status: 'cancelled' })], {
    now: Date.UTC(2026, 10, 11),
    origin: 'https://live.example',
  });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(ics.includes('DTSTART:20261112T060000Z'));
  assert.ok(ics.includes('DTEND:20261112T073000Z'));
  assert.ok(ics.includes('TRIGGER:-PT15M'));
  assert.ok(ics.includes('URL:https://live.example/#/classes/s1'));
  assert.ok(!ics.includes('gone@'));
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('Accounts\\, Ledgers\\; and'));
  for (const line of ics.split('\r\n'))
    assert.ok(new TextEncoder().encode(line).length <= 75, 'line too long: ' + line);
});

test('foldLine never splits a multi-byte character', () => {
  const line = 'SUMMARY:' + 'Mwalimu wa hesabu — darasa la kesho '.repeat(5);
  const folded = P.foldLine(line);
  assert.equal(folded.replace(/\r\n /g, ''), line);
});

test('loadSummary counts classes, hours and clashing classes', () => {
  const s = [
    sess('a', at(2026, 11, 11, 9), 120),
    sess('b', at(2026, 11, 11, 10), 60),
    sess('c', at(2026, 11, 12, 9), 60),
  ];
  assert.deepEqual(P.loadSummary(s), { classes: 3, hours: 4, clashes: 2 });
});

test('planReminders: lead time, immediate reminders, fired keys and moved classes', () => {
  const now = at(2026, 11, 11, 8);
  const s = [
    sess('a', now + 3600000),
    sess('b', now + 10 * 60000),
    sess('c', now - 3600000),
    sess('d', now + 60 * 3600000),
    sess('e', now + 7200000, 60, { status: 'cancelled' }),
  ];
  const plan = planReminders(s, { leadMin: 15, now });
  assert.deepEqual(
    plan.map(r => r.sessionId),
    ['b', 'a'],
  );
  assert.equal(plan[0].immediate, true);
  assert.equal(plan[0].fireAt, now);
  assert.equal(plan[1].fireAt, now + 45 * 60000);
  assert.equal(planReminders(s, { leadMin: 15, now, fired: new Set([plan[0].key]) }).length, 1);
  const moved = planReminders([{ ...s[0], plannedStart: s[0].plannedStart + 1800000 }], { leadMin: 15, now });
  assert.notEqual(moved[0].key, plan[1].key);
});

test('reminderText says how long is left', () => {
  const r = { startsAt: 1000 + 15 * 60000, title: 'Accounts', key: 'k' };
  assert.equal(reminderText(r, 1000, () => '09:00').title, 'Your class starts in 15 min');
  assert.equal(reminderText(r, r.startsAt, () => '09:00').title, 'Your class is about to start');
  assert.equal(reminderText(r, 1000, () => '09:00').body, 'Accounts · 09:00');
});

test('scheduler fires once at the right time, survives a reload, and cancels moved classes', () => {
  let clock = at(2026, 11, 11, 8);
  const timers = new Map();
  let nextId = 1;
  const setT = (fn, ms) => {
    const id = nextId++;
    timers.set(id, { fn, at: clock + ms });
    return id;
  };
  const clearT = id => timers.delete(id);
  const advance = ms => {
    clock += ms;
    for (const [id, t] of [...timers])
      if (t.at <= clock) {
        timers.delete(id);
        t.fn();
      }
  };
  const mem = {};
  const storage = {
    getItem: k => mem[k] ?? null,
    setItem: (k, v) => {
      mem[k] = v;
    },
  };
  const sent = [];
  const make = () =>
    createReminderScheduler({ notify: m => sent.push(m.title), now: () => clock, setT, clearT, storage });
  let sch = make();
  const cls = sess('a', clock + 3600000);
  assert.equal(sch.sync([cls], { leadMin: 15 }).length, 1);
  assert.equal(sch.pending(), 1);
  sch.sync([cls], { leadMin: 15 });
  assert.equal(sch.pending(), 1, 'syncing twice does not double up');
  advance(44 * 60000);
  assert.equal(sent.length, 0);
  advance(2 * 60000);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /starts in/);
  sch.stop();
  sch = make();
  assert.equal(sch.sync([cls], { leadMin: 15 }).length, 0, 'already fired: not planned again after a reload');
  const other = sess('b', clock + 3600000);
  sch.sync([other], { leadMin: 15 });
  sch.sync([{ ...other, plannedStart: other.plannedStart + 3600000 }], { leadMin: 15 });
  assert.equal(sch.pending(), 1, 'the old timer for the moved class was cancelled');
  sch.sync([other], { leadMin: 15, enabled: false });
  assert.equal(sch.pending(), 0);
});

const S = (attended, counted, remaining, minPct = 80) => ({ attended, counted, remaining, minPct });

test('classesNeeded and missBudget follow the staff rule', () => {
  assert.equal(E.classesNeeded(S(8, 10, 10)), 8);
  assert.equal(E.missBudget(S(8, 10, 10)), 2);
  assert.equal(E.classesNeeded(S(10, 10, 0)), 0);
  assert.equal(E.classesNeeded(S(4, 10, 2)), 6);
  assert.equal(E.missBudget(S(4, 10, 2)), -4);
  assert.equal(E.classesNeeded(S(7, 10, 0, 70)), 0);
});

test('projection and scenarios list every outcome from missing none to missing all', () => {
  const s = S(8, 10, 4);
  assert.deepEqual(E.projection(s, 4), { total: 14, attendedAll: 12, pct: 85.7, meets: true });
  assert.equal(E.projection(s, 0).meets, false);
  assert.equal(E.projection(s, 99).attendedAll, 12, 'cannot attend more than remain');
  const all = E.scenarios(s);
  assert.equal(all.length, 5);
  assert.deepEqual(
    all.map(x => x.meets),
    [true, false, false, false, false],
  );
  assert.equal(E.projection(S(0, 0, 0), 0).pct, null);
});

test('explain gives the right tone and wording for each situation', () => {
  assert.equal(E.explain(S(0, 0, 0)).tone, 'info');
  assert.equal(E.explain(S(9, 10, 0)).headline, 'You met the attendance requirement');
  assert.equal(E.explain(S(5, 10, 0)).tone, 'problem');
  assert.equal(E.explain(S(4, 10, 2)).headline, 'The required percentage can no longer be reached');
  assert.equal(E.explain(S(8, 10, 2)).headline, 'Attend every remaining class');
  assert.equal(E.explain(S(8, 10, 5)).headline, 'You can afford to miss one more class');
  assert.match(E.explain(S(10, 10, 10)).headline, /miss up to 4 of the 10 classes left/);
});
