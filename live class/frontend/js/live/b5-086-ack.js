// "Got it" banner: shows the oldest announcement the student has not confirmed and posts a receipt on tap.
import { h } from '../ui.js';
export default async function (c) {
  if (c.isStaff) return {};
  const box = h('div', { role: 'status', 'aria-live': 'polite' });
  const load = async () => {
    let res;
    try {
      res = await c.api.get(`/api/v1/sessions/${c.sid}/b5/announcement-pending`);
    } catch {
      return;
    }
    box.replaceChildren();
    const m = res.rows?.[0];
    if (!m) return;
    box.append(
      h(
        'div',
        { class: 'card' },
        h('b', {}, 'Announcement'),
        h('p', {}, m.text),
        h(
          'button',
          {
            onclick: async () => {
              try {
                await c.api.post(`/api/v1/sessions/${c.sid}/b5/announcement-ack`, { messageId: m.id });
              } catch {}
              load();
            },
          },
          'Got it',
        ),
      ),
    );
  };
  await load();
  const t = setInterval(load, 20000);
  return { el: box, stop: () => clearInterval(t) };
}
