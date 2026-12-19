import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../../frontend/js/learn/lib/class-phase.js';
import { MIN, HOUR } from '../../frontend/js/learn/lib/time.js';

const now = 1_000_000_000;
const cls = (status, startIn = 0) => ({
  id: 'c1',
  title: 'Accounts, 1',
  status,
  plannedStart: now + startIn,
  plannedEnd: now + startIn + HOUR,
});

test('phaseOf follows the status first, then the time until the start', () => {
  assert.equal(P.phaseOf(cls('cancelled'), now), 'cancelled');
  assert.equal(P.phaseOf(cls('ended', -2 * HOUR), now), 'after');
  assert.equal(P.phaseOf(cls('archived', -9 * HOUR), now), 'after');
  assert.equal(P.phaseOf(cls('live', -10 * MIN), now), 'live');
  assert.equal(P.phaseOf(cls('paused', -10 * MIN), now), 'live');
  assert.equal(P.phaseOf(cls('scheduled', 10 * MIN), now), 'starting');
  assert.equal(P.phaseOf(cls('open', 5 * MIN), now), 'starting');
  assert.equal(P.phaseOf(cls('scheduled', 5 * HOUR), now), 'soon');
  assert.equal(P.phaseOf(cls('scheduled', 3 * 24 * HOUR), now), 'later');
  assert.equal(P.phaseOf(cls('scheduled', 24 * HOUR), now), 'soon', 'exactly a day away is "soon"');
});

test('before a class: device, connection, outcomes, files and calendar, with finished steps marked', () => {
  const list = P.checklist('soon', { outcomes: 3, materials: 2, netTested: true, deviceChecked: false });
  assert.deepEqual(
    list.map(i => i.id),
    ['device', 'net', 'outcomes', 'materials', 'reminder'],
  );
  assert.deepEqual(
    list.map(i => i.done),
    [false, true, false, false, false],
  );
  assert.equal(list[2].title, 'Read the {n} learning outcomes');
  assert.deepEqual(list[2].vars, { n: 3 });
  assert.equal(P.checklist('later', { outcomes: 1, materials: 1 })[2].title, 'Read the learning outcome');
  assert.equal(
    P.checklist('later', { outcomes: 1, materials: 1 })[3].title,
    'Look at the file for this class',
  );
  assert.deepEqual(
    P.checklist('later', { outcomes: 0, materials: 0 }).map(i => i.id),
    ['device', 'net', 'reminder'],
    'nothing to read, nothing offered',
  );
});

test('during a class: join and notes only', () => {
  assert.deepEqual(
    P.checklist('live', { hasNote: true }).map(i => [i.id, i.done]),
    [
      ['join', false],
      ['notes', true],
    ],
  );
});

test('after a class the list depends on what exists: replay, quiz review, terms, feedback', () => {
  const full = P.checklist('after', {
    recordings: 1,
    glossary: 4,
    hasNote: false,
    feedbackDone: false,
    quizzes: [{ attempted: true, status: 'closed' }],
    attendance: 'present',
  });
  assert.deepEqual(
    full.map(i => i.id),
    ['sheet', 'replay', 'note', 'review', 'cards', 'feedback'],
  );
  assert.equal(full[0].text, '{n} key terms and the outcomes covered.');
  assert.deepEqual(full[0].vars, { n: 4 });
  const bare = P.checklist('after', {
    recordings: 0,
    glossary: 0,
    hasNote: true,
    feedbackDone: true,
    quizzes: [
      { attempted: false, status: 'closed' },
      { attempted: true, status: 'open' },
    ],
    attendance: 'present',
  });
  assert.deepEqual(
    bare.map(i => i.id),
    ['sheet', 'note'],
  );
  assert.equal(bare[1].done, true);
});

test('a missed class puts catching up first', () => {
  const list = P.checklist('after', { attendance: 'absent', recordings: 1, glossary: 0 });
  assert.equal(list[0].id, 'missed');
  assert.equal(list[0].href, '#/progress');
});

test('a cancelled class points back to the schedule', () => {
  const list = P.checklist('cancelled', {});
  assert.equal(list.length, 1);
  assert.equal(list[0].href, '#/schedule');
});

test('progress counts finished steps', () => {
  assert.deepEqual(P.progress([{ done: true }, { done: false }, { done: true }, { done: false }]), {
    done: 2,
    total: 4,
    pct: 50,
  });
  assert.deepEqual(P.progress([]), { done: 0, total: 0, pct: 0 });
});

test('icsForClass writes one event with the alarm and escaped text', () => {
  const ics = P.icsForClass(cls('scheduled', HOUR), { now, origin: 'https://x.test' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
  assert.ok(ics.includes('SUMMARY:Accounts\\, 1'));
  assert.ok(ics.includes('TRIGGER:-PT15M'));
  assert.ok(ics.includes('URL:https://x.test/#/classes/c1'));
  assert.equal(
    ics.match(/DTSTART:(\d{8}T\d{6}Z)/)[1],
    new Date(now + HOUR)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, ''),
  );
});
