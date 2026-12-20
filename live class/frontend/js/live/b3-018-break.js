import { h, toast } from '../ui.js';
export default async function (c) {
  if (!c.isStaff) return {};
  const el = h('div', { class: 'card', hidden: true, role: 'status' });
  c.on('break.suggested', d => {
    el.hidden = false;
    el.replaceChildren(
      h('b', {}, `You have been live for ${d.minutes} minutes.`),
      ' ',
      h(
        'button',
        {
          onclick: async () => {
            try {
              await c.api.post(`/api/v1/sessions/${c.sid}/pause`);
              toast('Paused for a break. Resume when ready.');
              el.hidden = true;
            } catch (e) {
              toast(e.message, true);
            }
          },
        },
        'Pause for a break',
      ),
      h(
        'button',
        {
          onclick: () => {
            el.hidden = true;
          },
        },
        'Later',
      ),
    );
  });
  return { el };
}
