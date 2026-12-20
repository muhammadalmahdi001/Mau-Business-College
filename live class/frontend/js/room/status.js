// Live status strip: connection quality, end-of-class countdown, exam conditions, paused notice and overrun notice.
import { h, mount, announce } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { fmtDuration } from '../core/format.js';
import { banner } from '../ui/banner.js';
import { poller } from '../core/poll.js';

import { lt } from '../learn/i18n.js';
const TIER = { good: 'Good connection', fair: 'Fair connection', poor: 'Weak connection' };

export function buildStatus(c) {
  const S = `/api/v1/sessions/${c.sid}`;
  const conn = h(
    'span',
    { class: 'conn', 'data-tier': 'good', title: lt('Connection quality') },
    h('span', { class: 'bars' }, h('i'), h('i'), h('i'), h('i')),
    h('span', { class: 'small' }, lt('Good connection')),
  );
  const strip = h('div', { class: 'end-banner stack-sm', 'aria-live': 'polite' });
  const state = { ending: null, exam: false, paused: false };
  let tick = null;

  function paint() {
    const left = state.ending ? Math.max(0, state.ending.endsAt - Date.now()) : null;
    mount(
      strip,
      state.paused
        ? banner(
            'waiting',
            lt('The class is paused'),
            lt('The trainer will carry on shortly. Stay in the room.'),
          )
        : null,
      state.exam
        ? banner('info', lt('Exam conditions'), lt('Chat and reactions are off. Work on your own.'))
        : null,
      state.ending && left !== null && left > 0
        ? banner(
            'waiting',
            Math.ceil(left / 60000) === 1
              ? lt('The class ends in 1 minute')
              : lt('The class ends in {a} minutes', { a: Math.ceil(left / 60000) }),
            lt('Finish what you are doing. Time left: {a}', { a: fmtDuration(left) }),
          )
        : null,
    );
  }
  async function quality() {
    const p = await c.api.get(`${S}/media/profile`).catch(() => null);
    if (!p) return;
    conn.dataset.tier = p.tier;
    conn.lastChild.textContent = TIER[p.tier] || lt('Connection');
    c.emit('connection.tier', p);
  }
  c.on('class.ending', d => {
    state.ending = d;
    paint();
    announce(`The class ends in ${d.minutes} minutes`, 'assertive');
  });
  c.on('exam.mode', d => {
    state.exam = !!d.on;
    paint();
  });
  c.on('session.state', d => {
    state.paused = d.status === 'paused';
    paint();
  });
  c.on('class.overrun', d => {
    state.ending = null;
    paint();
    c.toast?.(lt('The class has been extended by {a} minutes.', { a: d.minutes }));
  });
  c.on('media.policy', quality);
  const q = { p: null };
  return {
    conn,
    strip,
    start() {
      q.p = poller(quality, 20000);
      tick = setInterval(() => state.ending && paint(), 30000);
    },
    stop() {
      q.p?.stop();
      clearInterval(tick);
    },
  };
}
