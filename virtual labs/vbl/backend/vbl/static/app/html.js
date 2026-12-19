// Safe HTML templating. Every value interpolated into html`...` is escaped unless it was produced by html`` itself
// (or wrapped with raw() by code that has already escaped it). Server data is never trusted: company names, memos and
// descriptions are all user-controlled (see the batch 27 XSS fix on /lab).
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;", "`": "&#96;" };
export const esc = (v) => String(v ?? "").replace(/[&<>"'`]/g, (c) => ESC[c]);

class Safe {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Safe(String(s ?? ""));
export const isSafe = (v) => v instanceof Safe;

function part(v) {
  if (v === null || v === undefined || v === false) return "";
  if (v instanceof Safe) return v.s;
  if (Array.isArray(v)) return v.map(part).join("");
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += part(values[i]) + strings[i + 1];
  return new Safe(out);
}

// Attribute values go through html`` too, but ids used for aria/for must stay simple tokens.
export const token = (v) => String(v ?? "").replace(/[^A-Za-z0-9_-]/g, "");
