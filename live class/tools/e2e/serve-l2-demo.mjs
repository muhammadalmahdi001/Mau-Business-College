// Boots a server with demo history for the batch L2 browser check: past classes with attendance, one live class
// with an open quiz, and one finished class with shared notes, an outcome list and captions.
// Usage: node tools/e2e/serve-l2-demo.mjs [port]   (writes /tmp/l2info.json, then keeps running)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { boot } from '../../server.js';
import { seedHistory, makeLive } from '../lib/seed.js';

const port = +(process.argv[2] || 4301);
const ctx = await boot({ port, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lc-l2-')) });
seedHistory(ctx);
const live = makeLive(ctx, ['ST001', 'ST002', 'ST003']);
const quiz = ctx.db.t('quizzes').insert({
  sessionId: live.session.id,
  title: 'Accounts check',
  kind: 'quiz',
  status: 'open',
  shuffle: false,
  timeLimitSec: 600,
  createdBy: live.lead.id,
  questions: [
    {
      id: 'q1',
      text: 'Which side of a ledger holds assets that increase?',
      type: 'single',
      options: [
        { id: 'o1', text: 'Debit' },
        { id: 'o2', text: 'Credit' },
      ],
      correct: ['o1'],
      points: 2,
    },
    {
      id: 'q2',
      text: 'Select every item that is a liability.',
      type: 'multiple',
      options: [
        { id: 'o1', text: 'Bank loan' },
        { id: 'o2', text: 'Cash' },
        { id: 'o3', text: 'Trade creditors' },
      ],
      correct: ['o1', 'o3'],
      points: 3,
    },
    {
      id: 'q3',
      text: 'Depreciation reduces profit.',
      type: 'truefalse',
      options: [
        { id: 'true', text: 'True' },
        { id: 'false', text: 'False' },
      ],
      correct: ['true'],
      points: 1,
    },
  ],
});
const ended = makeLive(ctx, ['ST001', 'ST002'], { minutesAgo: 120 });
const sid = ended.session.id;
ctx.db
  .t('sessions')
  .update(sid, { status: 'ended', actualEnd: Date.now() - 3600000, plannedEnd: Date.now() - 3600000 });
ctx.db.t('classes').update(ended.cls.id, {
  title: 'Double entry basics',
  outcomes: ['Explain double entry', 'Post a journal', 'Prepare a trial balance'],
});
ctx.db.t('sstate').insert({ id: `${sid}:outcomes`, v: { done: [0, 1] } });
ctx.db.t('sstate').insert({
  id: `${sid}:sharednotes`,
  v: {
    version: 2,
    text: '# Double entry\n\nAsset: something the business owns.\nLiability: an amount the business owes.\nA ledger is a book of accounts.\n\n- [ ] Read chapter 3\n- Debit = left side',
  },
});
['Welcome to double entry.', 'Every transaction has two sides.', 'A ledger records each account.'].forEach(
  (text, i) =>
    ctx.db
      .t('b3_caption_lines')
      .insert({ sessionId: sid, text, lang: 'en', ts: Date.now(), tRel: 10 + i * 6 }),
);
fs.writeFileSync(
  '/tmp/l2info.json',
  JSON.stringify({ port, liveSid: live.session.id, endedSid: sid, quizId: quiz.id }),
);
console.log('ready', port);
setInterval(() => {}, 1 << 30);
