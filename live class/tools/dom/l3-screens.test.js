// DOM tests for the batch L3 screens: trainer quiz review, connections, caption console, and the alert cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { domAvailable, setupDom, fakeFetch, click, text, type, key, until, tick } from './harness.js';

const skip = domAvailable ? false : 'jsdom is not installed (npm install)';
const room = async (staff = true) => {
  const { api } = await import('../../frontend/js/core/api.js');
  const handlers = {};
  return { sid: 'ses_1', isStaff: staff, api, on: (t, f) => (handlers[t] = f), handlers, tabs: null };
};

const review = {
  classTitle: 'Networking',
  expected: 3,
  quizzes: [
    {
      id: 'q1',
      title: 'Check 1',
      status: 'closed',
      kind: 'quiz',
      submitted: 2,
      average: 62.5,
      median: 62.5,
      lowest: 25,
      highest: 100,
      buckets: Array.from({ length: 10 }, (_, i) => ({
        from: i * 10,
        to: i * 10 + 9,
        n: i === 2 || i === 9 ? 1 : 0,
      })),
      questions: [
        {
          id: 'a',
          text: 'What does DHCP do?',
          points: 1,
          right: 1,
          blank: 0,
          pctRight: 50,
          options: [],
          commonWrong: { id: '2', text: 'Names hosts', chosen: 1 },
        },
        {
          id: 'b',
          text: 'Pick two private ranges',
          points: 2,
          right: 0,
          blank: 1,
          pctRight: 0,
          options: [],
          commonWrong: null,
        },
      ],
      reteach: ['b'],
      notSubmitted: [{ id: 'u3', name: 'Zawadi Otieno' }],
      learners: [
        {
          id: 'u1',
          name: 'Amina Wanjiru',
          score: 1,
          max: 4,
          pct: 25,
          submittedAt: 1700000000000,
          auto: false,
        },
        {
          id: 'u2',
          name: 'Baraka Mwangi',
          score: 4,
          max: 4,
          pct: 100,
          submittedAt: 1700000100000,
          auto: false,
        },
      ],
    },
  ],
};

test(
  'quiz review: figures, the question to teach again, marks by learner, and who has not handed in',
  { skip },
  async () => {
    const d = setupDom();
    try {
      fakeFetch({ 'GET /api/v1/sessions/ses_1/l3/quiz-review': review });
      const mod = (await import('../../frontend/js/room/class-quiz-review.js')).default;
      const panel = mod(await room());
      d.root.append(panel.el);
      await panel.start();
      const t = text(d.root);
      assert.match(t, /Check 1/);
      assert.match(t, /62\.5%/);
      assert.match(t, /Worth teaching again: .*Question 2/);
      assert.match(t, /Most common wrong answer: Names hosts/);
      assert.match(t, /1 have not handed in/);
      assert.ok(!t.includes('[object Object]'), 'no component was appended as an object');
      const rows = [...d.root.querySelectorAll('tbody tr')].map(r => r.cells[0].textContent.trim());
      assert.deepEqual(
        rows,
        ['Amina Wanjiru', 'Baraka Mwangi'],
        'lowest mark first, so the trainer sees who needs help',
      );
    } finally {
      d.restore();
    }
  },
);

test('quiz review: learners never get the tab', { skip }, async () => {
  const d = setupDom();
  try {
    const mod = (await import('../../frontend/js/room/class-quiz-review.js')).default;
    assert.equal(mod(await room(false)), null);
    const nets = (await import('../../frontend/js/room/support-nets.js')).default;
    assert.equal(nets(await room(false)), null);
    const cc = (await import('../../frontend/js/room/caption-console.js')).default;
    assert.equal(cc(await room(false)), null);
  } finally {
    d.restore();
  }
});

test(
  'connections: shows the reading and first step, and counts those who did not share',
  { skip },
  async () => {
    const d = setupDom();
    try {
      fakeFetch({
        'GET /api/v1/sessions/ses_1/l3/net-tests': {
          sharing: 1,
          notSharing: 24,
          learners: [
            {
              id: 'u1',
              name: 'Amina Wanjiru',
              at: 1700000000000,
              level: 'problem',
              hint: 'The connection is too slow for video. Suggest audio only.',
              report: { rttMs: 900, downKbps: 200, upKbps: 100, verdict: 'bad' },
            },
          ],
        },
      });
      const mod = (await import('../../frontend/js/room/support-nets.js')).default;
      const panel = mod(await room());
      d.root.append(panel.el);
      await panel.start();
      const t = text(d.root);
      assert.match(t, /Amina Wanjiru/);
      assert.match(t, /Needs help/);
      assert.match(t, /Delay 900 ms · down 200 kbps · up 100 kbps/);
      assert.match(t, /Suggest audio only/);
      assert.match(t, /24 learners have not shared theirs/);
    } finally {
      d.restore();
    }
  },
);

test(
  'caption console: take the seat, type a line, Enter sends it with a sequence number, the box clears',
  { skip },
  async () => {
    const d = setupDom();
    try {
      const f = fakeFetch({
        'GET /api/v1/sessions/ses_1/l3/captions/status': { active: false },
        'GET /api/v1/l3/captions/phrases': { phrases: ['Please open page 12'] },
        'GET /api/v1/sessions/ses_1/l3/captions/mine': { lines: [] },
        'POST /api/v1/sessions/ses_1/l3/captions/start': b => ({
          active: true,
          source: b.source,
          lang: b.lang,
          by: 'Trainer',
        }),
        'POST /api/v1/sessions/ses_1/l3/captions/lines': b => ({
          saved: b.lines.map(l => ({ seq: l.seq })),
          duplicates: 0,
        }),
        'POST /api/v1/sessions/ses_1/l3/captions/stop': { active: false },
      });
      const mod = (await import('../../frontend/js/room/caption-console.js')).default;
      const panel = mod(await room());
      d.root.append(panel.el);
      await panel.start();
      // no speech recogniser in jsdom: the console starts on Type
      const take = [...d.root.querySelectorAll('button')].find(b => /captioner seat/.test(b.textContent));
      assert.ok(take, 'a button takes the seat');
      click(take);
      await until(
        () => f.calls.some(c => c.key === 'POST /api/v1/sessions/ses_1/l3/captions/start'),
        'the seat call',
      );
      assert.equal(f.calls.find(c => /start$/.test(c.key)).body.source, 'typist');
      await until(() => /You are captioning/.test(text(d.root)), 'the status');
      const box = d.root.querySelector('textarea');
      assert.ok(box.getAttribute('aria-label'), 'the typing box has a name');
      type(box, 'welcome everyone');
      key(box, 'Enter');
      assert.equal(box.value, '', 'the box clears after Enter');
      await until(() => f.calls.some(c => /captions\/lines$/.test(c.key)), 'the lines call');
      const sent = f.calls.find(c => /captions\/lines$/.test(c.key)).body.lines;
      assert.equal(sent[0].text, 'Welcome everyone');
      assert.equal(sent[0].seq, 1);
      // Shift+Enter is a new line, not a send
      type(box, 'one');
      key(box, 'Enter', { shiftKey: true });
      assert.equal(box.value, 'one');
      // the saved phrase is one tap
      const phrase = [...d.root.querySelectorAll('button')].find(b =>
        /Please open page 12/.test(b.textContent),
      );
      click(phrase);
      await until(
        () => f.calls.filter(c => /captions\/lines$/.test(c.key)).length >= 2,
        'the phrase being sent',
      );
      panel.stop();
    } finally {
      d.restore();
    }
  },
);

test('caption console: a taken seat offers a deliberate take-over, not a silent one', { skip }, async () => {
  const d = setupDom();
  try {
    const f = fakeFetch({
      'GET /api/v1/sessions/ses_1/l3/captions/status': { active: true, by: 'Mr Otieno' },
      'GET /api/v1/l3/captions/phrases': { phrases: [] },
      'GET /api/v1/sessions/ses_1/l3/captions/mine': { lines: [] },
      'POST /api/v1/sessions/ses_1/l3/captions/start': b =>
        b.takeover ? { active: true, by: 'Me' } : { __status: 409, error: 'captioner_active' },
    });
    const mod = (await import('../../frontend/js/room/caption-console.js')).default;
    const panel = mod(await room());
    d.root.append(panel.el);
    await panel.start();
    assert.match(text(d.root), /Mr Otieno is captioning/);
    click([...d.root.querySelectorAll('button')].find(b => /captioner seat/.test(b.textContent)));
    await until(
      () => [...d.root.querySelectorAll('button')].some(b => b.textContent.trim() === 'Take over'),
      'the take-over choice',
    );
    assert.equal(f.calls.filter(c => /start$/.test(c.key)).length, 1, 'nothing was taken yet');
    click([...d.root.querySelectorAll('button')].find(b => b.textContent.trim() === 'Take over'));
    await until(() => f.calls.filter(c => /start$/.test(c.key)).length === 2, 'the take-over call');
    assert.equal(f.calls.filter(c => /start$/.test(c.key))[1].body.takeover, true);
    panel.stop();
  } finally {
    d.restore();
  }
});

test(
  'alert cards: the share switch is off by default and saves what the learner chooses',
  { skip },
  async () => {
    const d = setupDom();
    try {
      const f = fakeFetch({
        'GET /api/v1/learner/net/share': { sharing: false },
        'PUT /api/v1/learner/net/share': b => ({ sharing: b.sharing }),
        'GET /api/v1/learner/week-email': { on: false, hasAddress: true },
        'PUT /api/v1/learner/week-email': b => ({ on: b.on }),
      });
      const { shareTestsCard, weekEmailCard } = await import('../../frontend/js/views/learn/phone-alerts.js');
      const share = await shareTestsCard();
      const mail = await weekEmailCard();
      d.root.append(share, mail);
      const boxes = [...d.root.querySelectorAll('input[type=checkbox]')];
      assert.equal(boxes.length, 2);
      assert.ok(
        boxes.every(b => !b.checked),
        'both start off',
      );
      assert.match(text(d.root), /Nothing is sent until you turn this on/);
      boxes[0].checked = true;
      boxes[0].dispatchEvent(new window.Event('change', { bubbles: true }));
      await until(() => f.calls.some(c => c.key === 'PUT /api/v1/learner/net/share'), 'the share save');
      assert.deepEqual(f.calls.find(c => c.key === 'PUT /api/v1/learner/net/share').body, { sharing: true });
      boxes[1].checked = true;
      boxes[1].dispatchEvent(new window.Event('change', { bubbles: true }));
      await until(() => /Sunday evening/.test(text(d.root)), 'the e-mail note');
    } finally {
      d.restore();
    }
  },
);

test(
  'alert cards: a browser without push explains itself instead of showing a dead button',
  { skip },
  async () => {
    const d = setupDom();
    try {
      fakeFetch({
        'GET /api/v1/learner/push': {
          prefs: { reminders: true, leadMin: 15, changes: true, weekly: true },
          leads: [5, 10, 15, 30, 60],
          devices: 0,
        },
      });
      const { phoneAlertsCard } = await import('../../frontend/js/views/learn/phone-alerts.js');
      const card = await phoneAlertsCard();
      d.root.append(card);
      await tick(20);
      assert.match(text(d.root), /cannot receive phone alerts/);
      assert.ok(
        ![...d.root.querySelectorAll('button')].some(b => /Turn on phone alerts/.test(b.textContent)),
      );
    } finally {
      d.restore();
    }
  },
);
