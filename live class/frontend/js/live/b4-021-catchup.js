// Shows the late-joiner catch-up card once when the student arrived 3+ minutes after the start; dismissible.
import { h } from '../ui.js';
export default async function (c) {
  let res;
  try {
    res = await c.api.get(`/api/v1/sessions/${c.sid}/b4/catchup`);
  } catch {
    return {};
  }
  if (!res.showCard) return {};
  const L = res.lists;
  const li = a =>
    a.length
      ? h(
          'ul',
          {},
          a.map(x => h('li', {}, typeof x === 'object' ? `${x.q} → ${x.a}` : String(x))),
        )
      : h('p', { class: 'mut' }, 'Nothing.');
  const el = h(
    'div',
    { class: 'card', role: 'status', 'aria-live': 'polite' },
    h('b', {}, `You joined ${res.card.missedMin} min after the start`),
    h('p', { class: 'mut' }, 'Already covered:'),
    li(L.agendaDone),
    L.polls.length ? h('p', {}, 'Polls before you came: ', L.polls.join('; ')) : null,
    L.notices.length ? h('p', {}, 'Notices: ', L.notices.join(' | ')) : null,
    L.answered.length ? h('div', {}, h('p', { class: 'mut' }, 'Answered questions:'), li(L.answered)) : null,
    h('button', { onclick: () => el.remove() }, 'Dismiss'),
  );
  return { el };
}
