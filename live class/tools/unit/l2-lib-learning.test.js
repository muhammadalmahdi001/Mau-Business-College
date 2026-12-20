// Pure logic behind the learner screens: heatmap, quiz state, outbox, markdown, transcript, captions, data saver, search, flashcards.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../../frontend/js/learn/lib/time.js';
import * as H from '../../frontend/js/learn/lib/heatmap.js';
import {
  createQuizState,
  timeLeftMs,
  urgency,
  fmtTimeLeft,
  spokenTimeLeft,
} from '../../frontend/js/learn/lib/quiz-state.js';
import { createOutbox } from '../../frontend/js/learn/lib/outbox.js';
import * as M from '../../frontend/js/learn/lib/markdown.js';
import * as V from '../../frontend/js/learn/lib/transcript.js';
import {
  createCaptionBuffer,
  wrapCaption,
  seedFromRecent,
} from '../../frontend/js/learn/lib/caption-buffer.js';
import * as D from '../../frontend/js/learn/lib/data-saver.js';
import * as S from '../../frontend/js/learn/lib/search.js';
import * as L from '../../frontend/js/learn/lib/leitner.js';

const Z = 'Africa/Nairobi';
const day = (y, m, d, hh = 9) => T.zonedTime({ y, m, d, hh }, Z);

test('buildHeat lays out whole weeks, picks the better outcome on a shared day and marks the future', () => {
  const now = day(2026, 11, 11);
  const per = [
    { date: day(2026, 11, 9), status: 'absent', title: 'A', lateMin: null },
    { date: day(2026, 11, 9, 14), status: 'late', title: 'B', lateMin: 9 },
    { date: day(2026, 11, 2), status: 'present', title: 'C', lateMin: 0 },
  ];
  const rows = H.buildHeat(per, { weeks: 3, now, zone: Z });
  assert.equal(rows.length, 3);
  assert.ok(rows.every(r => r.length === 7));
  const cell = rows.flat().find(c => c.key === '2026-11-09');
  assert.equal(cell.status, 'late');
  assert.equal(cell.classes, 2);
  assert.equal(rows.flat().find(c => c.key === '2026-11-02').status, 'present');
  assert.equal(rows.flat().find(c => c.key === '2026-11-13').future, true);
  assert.equal(rows.flat().find(c => c.key === '2026-11-10').status, null);
});

test('monthlyRates ignores excused classes and rollingRate follows the window', () => {
  const per = [
    { date: day(2026, 9, 5), status: 'present' },
    { date: day(2026, 9, 12), status: 'absent' },
    { date: day(2026, 10, 3), status: 'late' },
    { date: day(2026, 10, 10), status: 'excused' },
    { date: day(2026, 10, 17), status: 'present' },
  ];
  assert.deepEqual(
    H.monthlyRates(per, Z).map(m => [m.key, m.counted, m.pct]),
    [
      ['2026-09', 2, 50],
      ['2026-10', 2, 100],
    ],
  );
  const roll = H.rollingRate(per, 2);
  assert.deepEqual(
    roll.map(r => r.pct),
    [100, 50, 50, 100],
  );
});

test('trendWord compares the two halves and refuses to guess on little data', () => {
  const pts = pcts => pcts.map(pct => ({ pct }));
  assert.equal(H.trendWord(pts([50, 50])).word, 'Not enough classes yet to show a trend');
  assert.equal(H.trendWord(pts([40, 50, 80, 90])).word, 'Improving');
  assert.equal(H.trendWord(pts([90, 80, 50, 40])).word, 'Slipping');
  assert.equal(H.trendWord(pts([70, 72, 71, 70])).word, 'Steady');
});

test('lateSummary counts only attended classes with a known arrival', () => {
  const s = H.lateSummary([
    { status: 'present', lateMin: 0 },
    { status: 'late', lateMin: 12 },
    { status: 'absent', lateMin: null },
    { status: 'present', lateMin: 4 },
  ]);
  assert.deepEqual(s, { n: 3, average: 5.3, worst: 12, onTimeShare: 66.7 });
  assert.equal(H.lateSummary([]).n, 0);
});

const QS = [
  { id: 'q1', type: 'single', points: 2, options: [{ id: 'o1' }, { id: 'o2' }] },
  { id: 'q2', type: 'multiple', points: 3, options: [{ id: 'o1' }, { id: 'o2' }, { id: 'o3' }] },
  { id: 'q3', type: 'truefalse', points: 1, options: [{ id: 'true' }, { id: 'false' }] },
];

test('quiz state: single replaces, multiple toggles in option order, clear removes', () => {
  const q = createQuizState(QS);
  q.choose('q1', 'o1');
  q.choose('q1', 'o2');
  assert.equal(q.serialize().q1, 'o2');
  q.choose('q2', 'o3');
  q.choose('q2', 'o1');
  assert.deepEqual(q.serialize().q2, ['o1', 'o3']);
  q.choose('q2', 'o3');
  assert.deepEqual(q.serialize().q2, ['o1']);
  q.choose('q2', 'o1');
  assert.equal('q2' in q.serialize(), false);
  q.choose('q3', 'true');
  q.clear('q3');
  assert.equal(q.isAnswered('q3'), false);
  assert.equal(q.totalPoints(), 6);
});

test('quiz state: restores saved answers, tracks dirty, flags and the next question that needs attention', () => {
  const q = createQuizState(QS, { q1: 'o2', q2: ['o3'] });
  assert.equal(q.answeredCount(), 2);
  assert.equal(q.isDirty(), false);
  q.choose('q3', 'false');
  assert.equal(q.isDirty(), true);
  q.markSaved();
  assert.equal(q.isDirty(), false);
  assert.equal(q.toggleFlag('q1'), true);
  assert.equal(q.statusOf('q1'), 'flagged');
  assert.equal(q.statusOf('q2'), 'answered');
  q.goto(1);
  assert.equal(q.nextOpen(), 0, 'wraps round to the flagged question');
  q.toggleFlag('q1');
  assert.equal(q.nextOpen(), -1, 'everything answered and nothing flagged');
  assert.deepEqual(q.summary(), { total: 3, answered: 3, unanswered: 0, flagged: 0, complete: true });
});

test('quiz state: navigation is clamped and ids can be targeted', () => {
  const q = createQuizState(QS);
  assert.equal(q.prev(), 0);
  q.goto(99);
  assert.equal(q.index, 2);
  assert.equal(q.next(), 2);
  assert.equal(q.gotoId('q2'), 1);
  assert.equal(q.gotoId('nope'), 1);
  q.choose('ghost', 'x');
  assert.deepEqual(q.serialize(), {});
});

test('time left uses the server clock, and urgency and speech marks are sensible', () => {
  assert.equal(timeLeftMs({ deadline: null, serverNow: 0, loadedAt: 0 }), null);
  assert.equal(timeLeftMs({ deadline: 100000, serverNow: 40000, loadedAt: 5000, now: 15000 }), 50000);
  assert.equal(timeLeftMs({ deadline: 1000, serverNow: 5000, loadedAt: 0, now: 0 }), 0);
  assert.equal(urgency(null), 'none');
  assert.equal(urgency(30000), 'urgent');
  assert.equal(urgency(200000), 'soon');
  assert.equal(urgency(1800000), 'ok');
  assert.equal(urgency(350000, 3600000), 'soon');
  assert.equal(fmtTimeLeft(65000), '01:05');
  assert.equal(fmtTimeLeft(3725000), '1:02:05');
  assert.equal(spokenTimeLeft(300000), '5 minutes left');
  assert.equal(spokenTimeLeft(10000), '10 seconds left');
  assert.equal(spokenTimeLeft(299000), null);
});

const memory = () => {
  const m = {};
  return {
    getItem: k => m[k] ?? null,
    setItem: (k, v) => {
      m[k] = v;
    },
    m,
  };
};
const netErr = () => new Error('offline');
const httpErr = status => Object.assign(new Error('http ' + status), { status });

test('outbox keeps the latest entry per key and persists across a reload', () => {
  const st = memory();
  const a = createOutbox({ storage: st });
  a.enqueue({ key: 'note:s1', method: 'PUT', path: '/n/s1', body: { text: 'one' } });
  a.enqueue({ key: 'note:s1', method: 'PUT', path: '/n/s1', body: { text: 'two' } });
  a.enqueue({ key: 'hand', method: 'POST', path: '/hand' });
  assert.equal(a.size(), 2);
  const b = createOutbox({ storage: st });
  assert.equal(b.size(), 2);
  assert.equal(b.list().find(x => x.key === 'note:s1').body.text, 'two');
});

test('outbox drain: sends in order, stops on a network error and keeps the rest', async () => {
  const o = createOutbox({ storage: memory() });
  ['a', 'b', 'c'].forEach(k => o.enqueue({ key: k, method: 'POST', path: '/' + k }));
  const sent = [];
  const r = await o.drain(async e => {
    if (e.key === 'b' && !sent.includes('b!')) {
      sent.push('b!');
      throw netErr();
    }
    sent.push(e.key);
  });
  assert.deepEqual(sent, ['a', 'b!']);
  assert.equal(r.offline, true);
  assert.equal(r.kept, 2);
  const r2 = await o.drain(async e => {
    sent.push(e.key);
  });
  assert.deepEqual(r2.sent, ['b', 'c']);
  assert.equal(o.size(), 0);
});

test('outbox drain: a refusal (4xx) drops the entry and reports it, a 5xx is retried and eventually dropped', async () => {
  const o = createOutbox({ storage: memory() });
  o.enqueue({ key: 'bad', method: 'PUT', path: '/x', label: 'Note' });
  o.enqueue({ key: 'good', method: 'PUT', path: '/y' });
  const r = await o.drain(async e => {
    if (e.key === 'bad') throw httpErr(403);
  });
  assert.deepEqual(
    r.dropped.map(d => [d.key, d.status]),
    [['bad', 403]],
  );
  assert.deepEqual(r.sent, ['good']);
  o.enqueue({ key: 'flaky', method: 'PUT', path: '/z' });
  let last;
  for (let i = 0; i < 5; i++)
    last = await o.drain(async () => {
      throw httpErr(503);
    });
  assert.equal(last.dropped.length, 1);
  assert.equal(o.size(), 0);
});

test('outbox drain: concurrent calls share one run and listeners hear about changes', async () => {
  const o = createOutbox({ storage: memory() });
  const counts = [];
  o.onChange(n => counts.push(n));
  o.enqueue({ key: 'a', method: 'POST', path: '/a' });
  let calls = 0;
  const [r1, r2] = await Promise.all([
    o.drain(async () => {
      calls++;
    }),
    o.drain(async () => {
      calls++;
    }),
  ]);
  assert.equal(calls, 1);
  assert.equal(r1, r2);
  assert.deepEqual(counts.slice(-1), [0]);
});

test('markdown: blocks, lists, tasks, quotes and inline styles', () => {
  const tree = M.parseMarkdown(
    '# Title\n\nSome **bold** and *soft* text with `code`.\n\n- one\n- two\n\n1. first\n2) second\n\n- [ ] read\n- [x] write\n\n> quoted\n> more\n\n---',
  );
  assert.deepEqual(
    tree.map(b => b.type),
    ['h1', 'p', 'ul', 'ol', 'tasks', 'quote', 'hr'],
  );
  assert.equal(tree[2].items.length, 2);
  assert.deepEqual(
    tree[4].items.map(i => i.done),
    [false, true],
  );
  assert.deepEqual(
    tree[1].children.map(n => n.type),
    ['text', 'strong', 'text', 'em', 'text', 'code', 'text'],
  );
  assert.equal(M.plainText(tree[5].children), 'quoted more');
});

test('markdown never makes HTML or unsafe links', () => {
  const tree = M.parseMarkdown(
    '<script>alert(1)</script> [bad](javascript:alert(1)) [ok](https://example.org/a) [mail](mailto:a@b.co)',
  );
  const kids = tree[0].children;
  assert.ok(kids.every(n => ['text', 'link'].includes(n.type)));
  assert.equal(kids.filter(n => n.type === 'link').length, 2);
  assert.ok(
    kids.some(n => n.type === 'text' && n.text.includes('<script>')),
    'angle brackets stay as plain text',
  );
  assert.ok(!JSON.stringify(kids).includes('"href":"javascript'));
});

test('markdown helpers: word count, tasks, time marks', () => {
  assert.equal(M.wordCount('Net profit = gross profit - expenses'), 6);
  assert.equal(M.readingMinutes('a '.repeat(600)), 3);
  const src = '- [ ] a\ntext\n- [x] b\n- [ ] c';
  assert.deepEqual(M.taskProgress(src), { total: 3, done: 1 });
  assert.equal(M.toggleTask(src, 0), '- [x] a\ntext\n- [x] b\n- [ ] c');
  assert.equal(M.toggleTask(src, 1), '- [ ] a\ntext\n- [ ] b\n- [ ] c');
  assert.deepEqual(M.extractTimeMarks('@1:05 intro\nplain\n  @1:02:03 deep dive\n@99:99 no\n@2:30'), [
    { t: 65, text: 'intro' },
    { t: 3723, text: 'deep dive' },
  ]);
});

const VTT =
  'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nWelcome to <b>accounts</b>.\n\n2\n00:00:04.000 --> 00:00:06.000\nA ledger records every transaction.\n\n00:00:20.000 --> 00:00:22.000\nNext topic: depreciation of a ledger asset.\n\nbad block with no timing';

test('transcript: parse strips tags and sorts, toVtt round-trips', () => {
  const cues = V.parseVtt(VTT);
  assert.equal(cues.length, 3);
  assert.equal(cues[0].text, 'Welcome to accounts.');
  assert.equal(cues[0].end, 3.5);
  const again = V.parseVtt(V.toVtt(cues));
  assert.deepEqual(again, cues);
});

test('transcript: activeCue finds the playing cue or reports a gap', () => {
  const cues = V.parseVtt(VTT);
  assert.equal(V.activeCue(cues, 2), 0);
  assert.equal(V.activeCue(cues, 4), 1);
  assert.equal(V.activeCue(cues, 3.7), -1);
  assert.equal(V.activeCue(cues, 21), 2);
  assert.equal(V.activeCue(cues, 100), -1);
  assert.equal(V.activeCue([], 1), -1);
});

test('transcript: search needs every word, merges ranges and highlights', () => {
  const cues = V.parseVtt(VTT);
  const hits = V.searchCues(cues, 'ledger asset');
  assert.deepEqual(
    hits.map(h => h.index),
    [2],
  );
  assert.deepEqual(
    V.searchCues(cues, 'ledger').map(h => h.index),
    [1, 2],
  );
  assert.deepEqual(V.searchCues(cues, ''), []);
  const parts = V.highlightParts(hits[0].text, hits[0].ranges);
  assert.equal(parts.map(p => p.text).join(''), hits[0].text);
  assert.deepEqual(
    parts.filter(p => p.hit).map(p => p.text),
    ['ledger', 'asset'],
  );
});

test('transcript: paragraphs split on pauses and carry a timestamp label', () => {
  const paras = V.groupCues(V.parseVtt(VTT));
  assert.equal(paras.length, 2);
  assert.equal(paras[0].label, '0:01');
  assert.match(paras[0].text, /Welcome.*ledger/);
  assert.equal(paras[1].label, '0:20');
  assert.match(V.transcriptToText(V.parseVtt(VTT)), /^\[0:01\] Welcome/);
});

test('captions: wrap, join quick phrases, drop duplicates, fade after the time limit', () => {
  assert.deepEqual(wrapCaption('one two three four five', 10), ['one two', 'three four', 'five']);
  const b = createCaptionBuffer({ maxLines: 2, width: 20, ttlMs: 5000, joinWithinMs: 1000 });
  assert.equal(b.push({ id: 1, text: 'Good morning' }, 1000), true);
  assert.equal(b.push({ id: 1, text: 'Good morning' }, 1100), false, 'same id twice');
  assert.equal(b.push({ id: 2, text: '   ' }, 1100), false, 'empty');
  b.push({ id: 3, text: 'everyone' }, 1500);
  assert.deepEqual(b.visible(1600), ['Good morning', 'everyone']);
  b.push({ id: 4, text: 'Today we study ledgers and journals' }, 4000);
  assert.equal(b.visible(4100).length, 2, 'only the last two lines are kept');
  assert.deepEqual(b.visible(9500), [], 'everything has faded');
  assert.equal(b.history().length, 3);
  assert.equal(b.searchHistory('LEDGER').length, 1);
  assert.match(b.toText(), /Good morning/);
});

test('captions: a change of language starts a new line, and recent lines seed oldest first', () => {
  const b = createCaptionBuffer({ joinWithinMs: 5000 });
  b.push({ id: 'a', text: 'Hello', lang: 'en' }, 1000);
  b.push({ id: 'b', text: 'Habari', lang: 'sw' }, 1100);
  assert.deepEqual(b.visible(1200), ['Hello', 'Habari']);
  const s = createCaptionBuffer();
  seedFromRecent(
    s,
    [
      { id: 3, text: 'third' },
      { id: 2, text: 'second' },
      { id: 1, text: 'first' },
    ],
    100000,
  );
  assert.deepEqual(
    s.history().map(h => h.text),
    ['first', 'second', 'third'],
  );
});

test('data saver: the learner choice wins, then slow links, browser flag, battery', () => {
  assert.equal(D.chooseProfile({ pref: 'on' }).mode, 'saver');
  assert.equal(D.chooseProfile({ pref: 'off', effectiveType: '2g' }).mode, 'full');
  assert.equal(D.chooseProfile({ pref: 'auto', effectiveType: '2g' }).mode, 'audio');
  assert.equal(D.chooseProfile({ downlinkMbps: 0.2 }).mode, 'audio');
  assert.equal(D.chooseProfile({ saveData: true }).mode, 'saver');
  assert.equal(D.chooseProfile({ effectiveType: '3g' }).mode, 'saver');
  assert.equal(D.chooseProfile({ rttMs: 900 }).mode, 'saver');
  assert.equal(D.chooseProfile({ batteryLow: true }).mode, 'saver');
  assert.equal(D.chooseProfile({ hiddenTab: true }).mode, 'audio');
  const good = D.chooseProfile({});
  assert.equal(good.mode, 'full');
  assert.equal(good.receiveVideo, true);
  assert.equal(D.chooseProfile({ pref: 'on' }).sendVideoAllowed, false);
});

test('data saver: usage estimates fall as the profile gets lighter', () => {
  const full = D.estimateMbPerHour(D.chooseProfile({}));
  const saver = D.estimateMbPerHour(D.chooseProfile({ saveData: true }));
  const audio = D.estimateMbPerHour(D.chooseProfile({ effectiveType: '2g' }));
  assert.ok(full > saver && saver > audio && audio > 0);
  assert.equal(audio, 10.8);
  assert.match(D.describeUsage(audio), /Very light/);
  assert.match(D.describeUsage(full), /Heavy/);
  assert.deepEqual(
    D.readConnection({ connection: { effectiveType: '3g', downlink: 1.2, rtt: 300, saveData: true } }),
    { effectiveType: '3g', downlinkMbps: 1.2, rttMs: 300, saveData: true },
  );
  assert.equal(D.readConnection({}).effectiveType, '4g');
});

test('search: every word must match, earlier fields weigh more, accents are ignored', () => {
  const items = [
    { title: 'Trial balance', body: 'check debits equal credits' },
    { title: 'Ledger', body: 'the trial balance starts from the ledger' },
    { title: 'Café accounts', body: '' },
  ];
  const r = S.rank(items, 'trial balance', ['title', 'body']);
  assert.deepEqual(
    r.map(x => x.item.title),
    ['Trial balance', 'Ledger'],
  );
  assert.equal(S.rank(items, 'cafe', ['title']).length, 1);
  assert.equal(S.rank(items, 'zzz', ['title']).length, 0);
  assert.equal(S.rank(items, '', ['title']).length, 3);
});

test('search: highlight and letter groups', () => {
  const parts = S.highlight('Net profit and profit margin', 'profit');
  assert.equal(parts.map(p => p.text).join(''), 'Net profit and profit margin');
  assert.equal(parts.filter(p => p.hit).length, 2);
  assert.deepEqual(S.highlight('', 'x'), []);
  const g = S.groupByLetter([
    { term: 'Ledger' },
    { term: 'asset' },
    { term: 'Accrual' },
    { term: '3-way match' },
  ]);
  assert.deepEqual(
    g.map(x => x.letter),
    ['#', 'A', 'L'],
  );
  assert.deepEqual(
    g[1].items.map(i => i.term),
    ['Accrual', 'asset'],
  );
});

test('flashcards: remembered cards climb, forgotten cards drop to box one, due order is hardest first', () => {
  const t0 = 1_000_000;
  let c = L.newCard({ sessionId: 's', term: 'Asset', definition: 'Owned.' }, t0);
  assert.equal(c.box, 1);
  c = L.review(c, true, t0);
  assert.equal(c.box, 2);
  assert.equal(c.due, t0 + 2 * 86400000);
  c = L.review(L.review(L.review(L.review(c, true, t0), true, t0), true, t0), true, t0);
  assert.equal(c.box, L.MAX_BOX);
  c = L.review(c, false, t0);
  assert.equal(c.box, 1);
  assert.equal(c.seen, 6);
  const deck = [
    { ...c, id: 'a', box: 3, due: t0 - 1 },
    { ...c, id: 'b', box: 1, due: t0 - 5 },
    { ...c, id: 'c', box: 1, due: t0 - 9 },
    { ...c, id: 'd', box: 2, due: t0 + 9 },
  ];
  assert.deepEqual(
    L.dueCards(deck, t0).map(x => x.id),
    ['c', 'b', 'a'],
  );
  assert.equal(L.dueCards(deck, t0, 1).length, 1);
});

test('flashcards: merging keeps progress, updates definitions and adds new terms', () => {
  const t0 = 5;
  let deck = L.mergeDeck([], [{ term: 'Asset', definition: 'v1' }], 's1', t0);
  deck = deck.map(c => L.review(c, true, t0));
  deck = L.mergeDeck(
    deck,
    [
      { term: 'Asset', definition: 'v2' },
      { term: 'Equity', definition: 'e' },
    ],
    's1',
    t0,
  );
  assert.equal(deck.length, 2);
  const asset = deck.find(c => c.term === 'Asset');
  assert.equal(asset.definition, 'v2');
  assert.equal(asset.box, 2);
  const stats = L.deckStats(deck, t0 + 10 * 86400000);
  assert.equal(stats.total, 2);
  assert.equal(stats.due, 2);
  assert.deepEqual(stats.byBox, [1, 1, 0, 0, 0]);
});

test('cuesFromLines applies the recording offset, ends a cue at the next line and caps long gaps', () => {
  const lines = [
    { tRel: 10, text: 'one' },
    { tRel: 12, text: 'two' },
    { tRel: 40, text: 'three' },
    { tRel: 41, text: '   ' },
  ];
  const cues = V.cuesFromLines(lines, { offsetSec: 5 });
  assert.deepEqual(
    cues.map(c => [c.start, c.end, c.text]),
    [
      [5, 7, 'one'],
      [7, 15, 'two'],
      [35, 36, 'three'],
    ],
  );
  assert.deepEqual(V.cuesFromLines([{ tRel: 2, text: 'before the recording' }], { offsetSec: 30 }), []);
  assert.equal(V.cuesFromLines([{ tRel: 3, text: 'x' }])[0].end, 7);
});
