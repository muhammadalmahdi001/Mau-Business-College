// Student pace-pulse strip: four buttons, one tap per minute, thank-you state; server enforces the limit.
import { h } from '../ui.js';
export default async function (c) {
  if (c.isStaff) return {};
  const msg = h('span', { class: 'mut', 'aria-live': 'polite' }, '');
  const L = [
    ['too_fast', 'Too fast'],
    ['unclear', 'Unclear'],
    ['too_slow', 'Too slow'],
    ['ok', 'All good'],
  ];
  let busy = false;
  const send = async k => {
    if (busy) return;
    busy = true;
    try {
      await c.api.post(`/api/v1/sessions/${c.sid}/b5/pulse`, { kind: k });
      msg.textContent = 'Thanks — sent.';
    } catch (e) {
      msg.textContent =
        e?.data?.error === 'one_pulse_per_minute'
          ? `Wait ${e.data.retryAfterSec ?? 60} s before sending another.`
          : 'Could not send.';
    } finally {
      setTimeout(() => {
        busy = false;
      }, 1500);
    }
  };
  const el = h(
    'div',
    { class: 'card', role: 'group', 'aria-label': 'How is the pace?' },
    h('b', {}, 'How is the pace?'),
    ' ',
    ...L.map(([k, t]) => h('button', { onclick: () => send(k) }, t)),
    ' ',
    msg,
  );
  return { el };
}
