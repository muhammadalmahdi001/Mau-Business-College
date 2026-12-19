// Batch 34 input components (FE-FND-21/22/23). Rendering is pure (html``); the small wire*() functions attach behaviour after mount.
import { html, token } from "./html.js";
import { field } from "./components.js";
import { toMinor, money, digits, isIsoDate } from "./format.js";

// ---- FE-FND-21: typeahead. A text box with suggestions plus a hidden field that carries the chosen value. ----
const MAX_OPTIONS = 500;

// Exact label wins; otherwise a single prefix match; otherwise a single substring match. Anything ambiguous resolves to nothing.
export function resolveOption(options, text) {
  const t = String(text ?? "")
    .trim()
    .toLowerCase();
  if (!t) return null;
  const exact = options.find((o) => String(o.label).toLowerCase() === t);
  if (exact) return exact;
  const pre = options.filter((o) => String(o.label).toLowerCase().startsWith(t));
  if (pre.length === 1) return pre[0];
  const sub = options.filter((o) => String(o.label).toLowerCase().includes(t));
  return sub.length === 1 ? sub[0] : null;
}

export function lookupField({ id, name, label, options, value = "", required = false, hint }) {
  const i = token(id),
    n = name || i;
  const opts = (options || [])
    .slice(0, MAX_OPTIONS)
    .map((o) => ({ value: String(o.value), label: String(o.label) }));
  const chosen = opts.find((o) => o.value === String(value));
  const hintId = `${i}-hint`;
  return html`<div class="field">
    <label for="${i}">${label}${required ? html`<span class="req"> (required)</span>` : ""}</label>
    <input
      id="${i}"
      type="text"
      list="${i}-list"
      autocomplete="off"
      value="${chosen ? chosen.label : ""}"
      data-lookup
      data-options="${JSON.stringify(opts)}"
      aria-describedby="${hintId}"
    />
    <datalist id="${i}-list">
      ${opts.map((o) => html`<option value="${o.label}"></option>`)}
    </datalist>
    <input
      type="hidden"
      name="${n}"
      value="${chosen ? chosen.value : ""}"
      data-lookup-for="${i}"
      ${required ? html` data-required` : ""}
    />
    <p class="hint" id="${hintId}">
      ${hint || "Start typing, then choose one of the suggestions."}
    </p>
  </div>`;
}

export function wireLookups(root) {
  for (const box of root.querySelectorAll("[data-lookup]")) {
    let options = [];
    try {
      options = JSON.parse(box.dataset.options || "[]");
    } catch {
      /* no suggestions */
    }
    const hidden = root.querySelector(`[data-lookup-for="${box.id}"]`);
    if (!hidden) continue;
    const sync = () => {
      const hit = resolveOption(options, box.value);
      hidden.value = hit ? hit.value : "";
      const text = box.value.trim();
      box.setCustomValidity(
        text && !hit
          ? "Choose one of the suggestions."
          : !text && hidden.hasAttribute("data-required")
            ? "Choose an option."
            : "",
      );
    };
    box.addEventListener("input", sync);
    box.addEventListener("change", () => {
      const hit = resolveOption(options, box.value);
      if (hit) box.value = hit.label;
      sync();
    });
    sync();
  }
}

// ---- FE-FND-22: money input. Text in, integer minor units out; too many decimals are refused, never rounded. ----
export function moneyProblem(text, currency = "KES", { allowNegative = false } = {}) {
  const t = String(text ?? "").trim();
  if (!t) return "Enter an amount.";
  const d = digits(currency);
  const minor = toMinor(t, currency);
  if (minor === null) {
    if (/^-?[\d,]+\.\d+$/.test(t) && t.split(".")[1].length > d)
      return d
        ? `${currency} amounts have at most ${d} decimal places.`
        : `${currency} amounts are whole numbers.`;
    return "Enter a number such as 1,250.50.";
  }
  if (minor < 0 && !allowNegative) return "The amount cannot be negative.";
  return "";
}

// Throws an Error with the explanation when invalid, so a form handler can let onSubmit show it.
export function readMoney(text, currency = "KES", opts) {
  const p = moneyProblem(text, currency, opts);
  if (p) throw new Error(p);
  return toMinor(text, currency);
}

export function moneyField({
  id,
  name,
  label,
  currency = "KES",
  minor = null,
  required = false,
  hint,
}) {
  const d = digits(currency),
    c = token(currency);
  const value =
    minor === null || minor === undefined ? "" : money(minor, currency).replace(/,/g, "");
  return field({
    id,
    name,
    label: `${label} (${c})`,
    required,
    value,
    hint: hint || (d ? `Up to ${d} decimal places. Commas are fine.` : "Whole numbers only."),
    attrs: ` inputmode="decimal" autocomplete="off" data-money="${c}"`,
  });
}

export function wireMoney(root) {
  for (const el of root.querySelectorAll("[data-money]")) {
    const check = () => {
      const t = el.value.trim();
      el.setCustomValidity(t ? moneyProblem(t, el.dataset.money) : "");
    };
    el.addEventListener("input", check);
    el.addEventListener("blur", () => {
      check();
      const m = toMinor(el.value, el.dataset.money);
      if (m !== null && el.validity.valid) el.value = money(m, el.dataset.money).replace(/,/g, "");
    });
    check();
  }
}

// ---- FE-FND-23: date with accounting-period awareness. It warns; the server still refuses a closed period. ----
export function periodFor(periods, iso) {
  if (!isIsoDate(iso)) return null;
  return (periods || []).find((p) => p.start_date <= iso && iso <= p.end_date) || null;
}

export function periodState(periods, iso) {
  if (!iso) return { state: "empty", message: "" };
  if (!isIsoDate(iso)) return { state: "invalid", message: "Enter a real date." };
  const p = periodFor(periods, iso);
  if (!p)
    return {
      state: "missing",
      message:
        "No accounting period covers this date. Create the period first, or pick another date.",
    };
  if (p.status !== "OPEN")
    return {
      state: "closed",
      period: p,
      message: `${p.name} is ${String(p.status).toLowerCase()}. Entries cannot be posted into it; pick a date in an open period or ask your trainer to reopen it.`,
    };
  return { state: "open", period: p, message: `Posts to ${p.name}.` };
}

export function periodDateField({ id, name, label, value = "", periods = [], required = false }) {
  const i = token(id);
  const compact = periods.map((p) => ({
    name: p.name,
    start_date: p.start_date,
    end_date: p.end_date,
    status: p.status,
  }));
  const st = periodState(periods, value);
  return html`<div class="field">
    <label for="${i}">${label}${required ? html`<span class="req"> (required)</span>` : ""}</label>
    <input
      id="${i}"
      name="${name || i}"
      type="date"
      value="${value}"
      ${required ? html` required` : ""}
      data-periods="${JSON.stringify(compact)}"
      aria-describedby="${i}-period"
    />
    <p class="hint period-${st.state}" id="${i}-period" aria-live="polite">${st.message}</p>
  </div>`;
}

export function wirePeriodDates(root) {
  for (const el of root.querySelectorAll("[data-periods]")) {
    let periods = [];
    try {
      periods = JSON.parse(el.dataset.periods || "[]");
    } catch {
      /* treated as no periods */
    }
    const out = root.querySelector(`#${el.id}-period`);
    const update = () => {
      const s = periodState(periods, el.value);
      if (out) {
        out.textContent = s.message;
        out.className = `hint period-${s.state}`;
      }
    };
    el.addEventListener("input", update);
    el.addEventListener("change", update);
  }
}
