// Money is integer minor units on the server (never floats). Percentages from the API are already percent numbers.
export const MINOR_DIGITS = { KES: 2, USD: 2, EUR: 2, GBP: 2, UGX: 0, TZS: 2, RWF: 0, JPY: 0 };

export function digits(currency) {
  return currency in MINOR_DIGITS ? MINOR_DIGITS[currency] : 2;
}

// 90000000 KES -> "900,000.00". Negative amounts keep a minus sign (the CSS paints it in red ink).
export function money(minor, currency = "KES", { symbol = false } = {}) {
  if (minor === null || minor === undefined || Number.isNaN(Number(minor))) return "";
  const d = digits(currency);
  const neg = Number(minor) < 0;
  let n = BigInt(Math.abs(Math.trunc(Number(minor))));
  const base = 10n ** BigInt(d);
  const whole = (n / base).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const frac = d ? "." + (n % base).toString().padStart(d, "0") : "";
  return (neg ? "-" : "") + (symbol ? currency + " " : "") + whole + frac;
}

// Parse what a person types ("1,250.5") into minor units without floating point error. Returns null when invalid.
export function toMinor(text, currency = "KES") {
  const d = digits(currency);
  const t = String(text ?? "")
    .trim()
    .replace(/,/g, "");
  const m = /^(-)?(\d+)(?:\.(\d+))?$/.exec(t);
  if (!m) return null;
  if ((m[3] || "").length > d) return null;
  const v = BigInt(m[2]) * 10n ** BigInt(d) + BigInt((m[3] || "").padEnd(d, "0") || "0");
  const out = Number(v);
  if (!Number.isSafeInteger(out)) return null;
  return m[1] ? -out : out;
}

export function pct(v, d = 1) {
  return v === null || v === undefined ? "" : Number(v).toFixed(d) + "%";
}

export function date(iso) {
  if (!iso) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return String(iso);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][
    Number(m[2]) - 1
  ];
  return `${Number(m[3])} ${mon} ${m[1]}`;
}

export function dateTime(iso) {
  if (!iso) return "";
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(iso);
  return m ? `${date(m[1])}, ${m[2]}:${m[3]} UTC` : String(iso);
}

export function label(code) {
  if (!code) return "";
  const s = String(code).replace(/[._]/g, " ").toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function today() {
  return new Date().toISOString().slice(0, 10);
}
export function yearStart() {
  return today().slice(0, 4) + "-01-01";
}
export function yearEnd() {
  return today().slice(0, 4) + "-12-31";
}

// A real calendar date: 2026-02-31 is rejected (Date.parse alone lets it through), so the value must survive a round trip.
export const isIsoDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || "")) return false;
  const d = new Date(s + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};
