// Staff-only colour strip that refreshes the room health score every 20 s.
import { h } from '../ui.js';
export default async function (c) {
  if (!c.isStaff) return {};
  const el = h(
    'div',
    {
      role: 'status',
      'aria-live': 'polite',
      style: 'padding:.3rem .6rem;border-radius:6px;color:#fff;background:#777;font-size:.85rem',
    },
    'Room health…',
  );
  let t = null;
  const COL = { green: '#1f9d62', amber: '#c98a00', red: '#c0392b' };
  const tick = async () => {
    try {
      const r = await c.api.get(`/api/v1/sessions/${c.sid}/b4/room-health`);
      el.style.background = COL[r.light] || '#777';
      el.textContent =
        `Room ${r.light} ${r.score}` +
        (r.reasons.length ? ' — ' + r.reasons.map(x => x.what).join(', ') : '');
    } catch {
      /* keep last */
    }
  };
  return {
    el,
    start() {
      tick();
      t = setInterval(tick, 20000);
    },
    stop() {
      clearInterval(t);
    },
  };
}
