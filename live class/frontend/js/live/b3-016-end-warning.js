import { h } from '../ui.js';
export default async function (c) {
  const el = h('div', { class: 'card', hidden: true, role: 'status' });
  let endsAt = null,
    tick = null;
  const draw = () => {
    const ms = endsAt - Date.now();
    if (ms <= 0) {
      el.hidden = true;
      return;
    }
    const m = Math.floor(ms / 60000),
      s = Math.floor((ms % 60000) / 1000);
    el.textContent = `Class ends in ${m}:${String(s).padStart(2, '0')}`;
  };
  c.on('class.ending', d => {
    endsAt = d.endsAt;
    el.hidden = false;
    draw();
    clearInterval(tick);
    tick = setInterval(draw, 1000);
  });
  c.on('class.extended', d => {
    endsAt = d.endsAt;
  });
  return { el, stop: () => clearInterval(tick) };
}
