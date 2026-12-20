import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../frontend/js/learn/lib/revision-plan.js';
import { zonedTime, dayKey } from '../../frontend/js/learn/lib/time.js';

const Z = 'Africa/Nairobi';
const day = (y, m, d, hh = 9) => zonedTime({ y, m, d, hh }, Z);
const NOW = day(2026, 11, 12, 15); // Thursday
const topics = [
  { id: 't1', title: 'Double entry', weight: 1 },
  { id: 't2', title: 'Trial balance', weight: 1 },
  { id: 't3', title: 'Final accounts', weight: 2 },
];
const ALL = [0, 1, 2, 3, 4, 5, 6];

test('availableDays runs from tomorrow to the day before the exam and honours the chosen weekdays', () => {
  const days = R.availableDays({ now: NOW, examAt: day(2026, 11, 20, 9), weekdays: ALL, zone: Z });
  assert.deepEqual(
    days.map(d => dayKey(d, Z)),
    ['2026-11-13', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'],
  );
  const weekdaysOnly = R.availableDays({
    now: NOW,
    examAt: day(2026, 11, 20),
    weekdays: [1, 2, 3, 4, 5],
    zone: Z,
  });
  assert.deepEqual(
    weekdaysOnly.map(d => dayKey(d, Z)),
    ['2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19'],
  );
  assert.deepEqual(
    R.availableDays({ now: NOW, examAt: day(2026, 11, 13), weekdays: ALL, zone: Z }),
    [],
    'an exam tomorrow leaves no study days',
  );
  assert.deepEqual(R.availableDays({ now: NOW, examAt: day(2026, 11, 1), weekdays: ALL, zone: Z }), []);
});

test('with no topics or no days the plan is empty and says why', () => {
  assert.deepEqual(R.buildPlan({ topics: [], days: [1], zone: Z }).warnings, [
    { text: 'Choose at least one topic.' },
  ]);
  assert.match(R.buildPlan({ topics, days: [], zone: Z }).warnings[0].text, /no study days/);
});

const days14 = R.availableDays({ now: NOW, examAt: day(2026, 11, 27), weekdays: ALL, zone: Z });

test('a two-week plan learns every topic, recalls each one later, reviews at the end and eases the last day', () => {
  const plan = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  assert.equal(plan.days.length, 14);
  for (const t of topics) {
    assert.ok(
      plan.days.some(d => d.tasks.some(x => x.kind === 'learn' && x.topicId === t.id)),
      `${t.id} is learned`,
    );
    assert.equal(
      plan.days.filter(d => d.tasks.some(x => x.kind === 'recall' && x.topicId === t.id)).length,
      1,
      `${t.id} is recalled once`,
    );
  }
  const last = plan.days.at(-1);
  assert.ok(last.tasks.some(x => x.kind === 'rest'));
  assert.ok(last.minutes <= 30, 'the last day is a lighter day');
  const reviewDays = plan.days.filter(d => d.tasks.some(x => x.kind === 'review'));
  assert.equal(reviewDays.length, 2);
  assert.equal(reviewDays.at(-1), last);
  for (const d of plan.days) assert.ok(d.minutes <= 60, `${d.key} is within the daily limit`);
  assert.equal(plan.warnings.length, 0);
});

test('a topic marked harder gets about twice the study time of a normal one', () => {
  const plan = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  const minutes = id =>
    plan.days
      .flatMap(d => d.tasks)
      .filter(t => t.kind === 'learn' && t.topicId === id)
      .reduce((s, t) => s + t.minutes, 0);
  assert.ok(
    minutes('t3') >= 1.8 * minutes('t1') && minutes('t3') <= 2.2 * minutes('t1'),
    `${minutes('t3')} vs ${minutes('t1')}`,
  );
  assert.equal(minutes('t1'), minutes('t2'));
});

test('no sitting is longer than fifty minutes and every task is for a known topic', () => {
  const plan = R.buildPlan({ topics, days: days14, minutesPerDay: 120, zone: Z });
  const ids = new Set(topics.map(t => t.id));
  for (const t of plan.days.flatMap(d => d.tasks).filter(x => x.minutes)) {
    assert.ok(t.minutes <= R.BLOCK_MAX, `${t.kind} ${t.minutes}`);
    assert.ok(ids.has(t.topicId));
  }
});

test('too little time is reported rather than hidden', () => {
  const few = days14.slice(0, 4);
  const plan = R.buildPlan({ topics, days: few, minutesPerDay: 30, zone: Z });
  const w = plan.warnings.find(x => /There is time for about/.test(x.text));
  assert.ok(w);
  assert.ok(w.vars.need > w.vars.have);
  const short = R.buildPlan({ topics, days: days14, minutesPerDay: 10, zone: Z }).warnings[0];
  assert.match(short.text, /very short/);
  assert.deepEqual(short.vars, { n: 10, min: 20 });
});

test('very short runs keep at least one learning day and do not review before learning', () => {
  const two = R.buildPlan({
    topics: topics.slice(0, 1),
    days: days14.slice(0, 2),
    minutesPerDay: 60,
    zone: Z,
  });
  assert.equal(two.days.length, 2);
  assert.ok(two.days[0].tasks.some(t => t.kind === 'learn'));
  const one = R.buildPlan({
    topics: topics.slice(0, 1),
    days: days14.slice(0, 1),
    minutesPerDay: 60,
    zone: Z,
  });
  assert.ok(one.days[0].tasks.some(t => t.kind === 'learn'));
  assert.ok(!one.days[0].tasks.some(t => t.kind === 'review'));
});

test('the same inputs always give the same plan', () => {
  const a = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  const b = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  assert.deepEqual(a, b);
});

test('summarize counts days, minutes and task kinds', () => {
  const plan = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  const s = R.summarize(plan);
  assert.equal(s.days, 14);
  assert.equal(s.minutes, plan.totalMinutes);
  assert.equal(s.recall, 3);
  assert.ok(s.learn >= 3 && s.review >= 3);
});

test('text export lists each day with its tasks, and the calendar file has one all-day event per day', () => {
  const plan = R.buildPlan({ topics, days: days14.slice(0, 5), minutesPerDay: 60, zone: Z });
  const text = R.planToText(plan, 'Accounts CAT', ts => dayKey(ts, Z));
  assert.match(text, /^Revision plan for Accounts CAT\n\n2026-11-13\n {2}Study: Double entry/);
  const ics = R.planToIcs(plan, 'Accounts, CAT', { now: Date.UTC(2026, 10, 12) });
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 5);
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20261113'));
  assert.ok(ics.includes('DTEND;VALUE=DATE:20261114'));
  assert.ok(ics.includes('SUMMARY:Revise: Accounts\\, CAT'));
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
});

test('a topic never has two study sittings on the same day', () => {
  for (const minutes of [45, 60, 90, 120]) {
    const plan = R.buildPlan({ topics, days: days14, minutesPerDay: minutes, zone: Z });
    for (const d of plan.days) {
      const learnIds = d.tasks.filter(t => t.kind === 'learn').map(t => t.topicId);
      assert.equal(new Set(learnIds).size, learnIds.length, `${d.key} at ${minutes} minutes a day`);
    }
  }
});

test('each recall comes at least two study days after the first sitting of that topic, and before the review days', () => {
  const plan = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  const idx = (kind, id) => plan.days.findIndex(d => d.tasks.some(t => t.kind === kind && t.topicId === id));
  const reviewStart = plan.days.findIndex(d => d.tasks.some(t => t.kind === 'review'));
  for (const t of topics) {
    assert.ok(idx('recall', t.id) >= idx('learn', t.id) + 2, `${t.id} recall too early`);
    assert.ok(idx('recall', t.id) < reviewStart, `${t.id} recall should come before the review days`);
  }
});

test('on the first review day every topic is reviewed, not just the first one', () => {
  const plan = R.buildPlan({ topics, days: days14, minutesPerDay: 60, zone: Z });
  const firstReview = plan.days.find(d => d.tasks.some(t => t.kind === 'review'));
  assert.deepEqual(
    firstReview.tasks.filter(t => t.kind === 'review').map(t => t.topicId),
    ['t1', 't2', 't3'],
  );
});
