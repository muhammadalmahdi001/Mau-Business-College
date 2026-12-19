// Safe HTML templating. Anything interpolated is escaped unless it is itself the result of html`` or raw().
// The page's content-security policy forbids inline styles and scripts, so nothing here produces either.
class Safe {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export const raw = (s) => new Safe(String(s));
const part = (v) =>
  v instanceof Safe
    ? v.s
    : Array.isArray(v)
      ? v.map(part).join("")
      : v == null || v === false
        ? ""
        : esc(v);
export const html = (strings, ...vals) =>
  new Safe(strings.reduce((o, s, i) => o + s + (i < vals.length ? part(vals[i]) : ""), ""));
export const mount = (el, safe) => {
  el.innerHTML = String(safe);
  return el;
};
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
let uid = 0;
export const nextId = (p = "f") => `${p}${++uid}`;
