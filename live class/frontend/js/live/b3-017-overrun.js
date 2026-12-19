import { h } from '../ui.js';
import { toast } from '../ui.js';
export default async function (c) {
  if (!c.isStaff) return {};
  const el = h('div', { class: 'card', hidden: true, role: 'alert' });
  c.on('overrun.prompt', d => {
    el.hidden = false;
    el.replaceChildren(
      h('b', {}, 'The class is past its planned end. Extend?'),
      h(
        'div',
        { class: 'row' },
        ...d.options.map(m =>
          h(
            'button',
            {
              onclick: async () => {
                try {
                  await c.api.post(`/api/v1/sessions/${c.sid}/overrun/extend`, { minutes: m });
                  el.hidden = true;
                  toast(`Extended by ${m} min`);
                } catch (e) {
                  toast(e.message, true);
                }
              },
            },
            `+${m} min`,
          ),
        ),
        h(
          'button',
          {
            onclick: () => {
              el.hidden = true;
            },
          },
          'No, finish up',
        ),
      ),
    );
  });
  return { el };
}
