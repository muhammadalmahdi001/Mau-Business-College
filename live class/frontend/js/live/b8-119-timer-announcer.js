// B8-119 client: announce quiz time-left at thresholds through the #live region.
export const words = s =>
  s >= 120 && s % 60 === 0 ? `${s / 60} minutes left` : s === 60 ? '1 minute left' : `${s} seconds left`;
export default async function (c) {
  let thr = [300, 120, 60, 30, 10];
  try {
    thr = (await c.api.get('/api/v1/b8/browser/timer-thresholds')).seconds;
  } catch {}
  const said = new WeakMap();
  const say = m => {
    const l = document.getElementById('live');
    if (l) l.textContent = m;
  };
  const check = el => {
    const m = /(\d+)\s*s/.exec(el.textContent || '');
    if (!m) return;
    const left = +m[1];
    const done = said.get(el) || new Set();
    const t = thr.filter(x => left <= x && !done.has(x)).sort((a, b) => a - b)[0];
    if (t !== undefined) {
      for (const x of thr) if (left <= x) done.add(x);
      said.set(el, done);
      say(words(t));
    }
  };
  const mo = new MutationObserver(() => document.querySelectorAll('[role=timer]').forEach(check));
  mo.observe(document.body, { subtree: true, childList: true, characterData: true });
  document.querySelectorAll('[role=timer]').forEach(check);
  return {
    stop() {
      mo.disconnect();
    },
  };
}
