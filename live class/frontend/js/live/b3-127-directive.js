import { h } from '../ui.js';
export default async function (c) {
  const el = h('div', { class: 'card', role: 'status', hidden: true });
  c.on('media.directive', d => {
    el.hidden = false;
    el.textContent = d.text;
    setTimeout(() => {
      el.hidden = true;
    }, 15000);
  });
  return { el };
}
