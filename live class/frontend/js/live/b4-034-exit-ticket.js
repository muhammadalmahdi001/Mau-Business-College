// Students get a small confidence form (1–5 per learning outcome) during the last 15 minutes and for 24 h after class.
import { h } from '../ui.js';
export default async function (c) {
  if (c.isStaff) return {};
  let f;
  try {
    f = await c.api.get(`/api/v1/sessions/${c.sid}/b4/exit-ticket/form`);
  } catch {
    return {};
  }
  if (!f.open || !f.outcomes.length) return {};
  const sel = f.outcomes.map((o, i) =>
    h(
      'select',
      { 'aria-label': 'Confidence for ' + o },
      [1, 2, 3, 4, 5].map(n =>
        h('option', { value: n, selected: (f.mine ? f.mine[i] : 3) === n }, String(n)),
      ),
    ),
  );
  const msg = h('span', { class: 'mut', role: 'status' });
  const el = h(
    'div',
    { class: 'card' },
    h('b', {}, 'Exit ticket: how confident are you? (1 = lost, 5 = could teach it)'),
    ...f.outcomes.map((o, i) => h('label', { style: 'display:block;margin:.25rem 0' }, o + ' ', sel[i])),
    h(
      'button',
      {
        class: 'pri',
        onclick: async () => {
          try {
            await c.api.post(`/api/v1/sessions/${c.sid}/b4/exit-ticket`, {
              ratings: sel.map(s => Number(s.value)),
            });
            msg.textContent = 'Thanks, saved.';
          } catch (e) {
            msg.textContent = String(e.message || e);
          }
        },
      },
      'Submit',
    ),
    ' ',
    msg,
  );
  return { el };
}
