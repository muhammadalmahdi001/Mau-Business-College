import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../../frontend/js/learn/lib/storage-report.js';

const store = (init = {}) => {
  const m = new Map(Object.entries(init));
  return {
    get length() {
      return m.size;
    },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    m,
  };
};

test('describeEntry recognises quiz submissions, quiz answers, notes and anything else', () => {
  assert.equal(R.describeEntry({ key: 'quiz:s1:q1:submit' }).kind, 'quiz-submit');
  assert.equal(R.describeEntry({ key: 'quiz:s1:q1' }).risk, 'high');
  assert.equal(R.describeEntry({ key: 'note:s1', label: 'Accounts' }).title, 'Note: Accounts');
  assert.equal(R.describeEntry({ key: 'note:s1' }).title, 'Class note');
  assert.equal(R.describeEntry({ key: 'hand', label: 'Raise hand' }).title, 'Raise hand');
  assert.equal(R.describeEntry({ key: 'x' }).title, 'Pending change');
});

test('ageText and formatBytes read in plain words', () => {
  assert.equal(R.ageText(10_000), 'just now');
  assert.equal(R.ageText(5 * 60_000), '5 min ago');
  assert.equal(R.ageText(3 * 3_600_000), '3 h ago');
  assert.equal(R.ageText(86_400_000), '1 day ago');
  assert.equal(R.ageText(3 * 86_400_000), '3 days ago');
  assert.equal(R.formatBytes(512), '512 B');
  assert.equal(R.formatBytes(2048), '2.0 KB');
  assert.equal(R.formatBytes(20 * 1024), '20 KB');
  assert.equal(R.formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(R.formatBytes(3 * 1024 ** 3), '3.0 GB');
  assert.equal(R.formatBytes(-1), '—');
});

test('summarize orders by risk then age, flags old items and totals the size', () => {
  const now = 10 * 86_400_000;
  const entries = [
    { key: 'note:a', at: now - 1000, body: { text: 'x' } },
    { key: 'quiz:s:q', at: now - 2 * 86_400_000, body: { answers: {} } },
    { key: 'other', at: now - 5000 },
    { key: 'note:b', at: now - 2000 },
  ];
  const s = R.summarize(entries, now);
  assert.deepEqual(
    s.items.map(i => i.key),
    ['quiz:s:q', 'note:b', 'note:a', 'other'],
  );
  assert.equal(s.count, 4);
  assert.equal(s.staleCount, 1);
  assert.equal(s.hasQuiz, true);
  assert.equal(s.oldest, now - 2 * 86_400_000);
  assert.ok(s.bytes > 100);
  assert.deepEqual(R.summarize([], now), {
    items: [],
    count: 0,
    bytes: 0,
    staleCount: 0,
    hasQuiz: false,
    oldest: null,
  });
});

test('usageText reports the share of the quota used, or says it is unavailable', () => {
  assert.equal(
    R.usageText({ usage: 5 * 1024 * 1024, quota: 100 * 1024 * 1024 }).text,
    '5.0 MB used of 100 MB (5%)',
  );
  assert.equal(R.usageText({ usage: 1, quota: 1000 }).pct, 0.1);
  assert.equal(R.usageText(null).pct, null);
  assert.equal(R.usageText({ usage: 1, quota: 0 }).pct, null);
});

test('localDataReport lists only the app keys that exist, and groups replay positions', () => {
  const s = store({ lc_deck_v1: '[1,2,3]', other_site_key: 'x', lc_resume_a: '10', lc_resume_b: '20' });
  const rows = R.localDataReport(s);
  assert.deepEqual(
    rows.map(r => r.key),
    ['lc_deck_v1', 'lc_resume_*'],
  );
  assert.equal(rows[1].count, 2);
  assert.equal(R.localDataReport(store()).length, 0);
});

test('clearLocal removes only keys the app owns', () => {
  const s = store({
    lc_deck_v1: '[]',
    lc_resume_a: '1',
    lc_resume_b: '2',
    keep_me: 'yes',
    lc_prefs_v2: '{}',
  });
  assert.equal(R.clearLocal(s, 'lc_deck_v1'), 1);
  assert.equal(R.clearLocal(s, 'lc_deck_v1'), 0, 'already gone');
  assert.equal(R.clearLocal(s, 'lc_resume_*'), 2);
  assert.equal(R.clearLocal(s, 'keep_me'), 0, 'not an app key: refused');
  assert.equal(
    R.clearLocal(s, 'lc_prefs_v2'),
    0,
    'the main app preferences are not offered for clearing here',
  );
  assert.deepEqual([...s.m.keys()].sort(), ['keep_me', 'lc_prefs_v2']);
});
