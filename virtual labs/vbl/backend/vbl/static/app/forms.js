// Batch 36: declarative forms. A screen describes its fields once; this renders them with the batch 34 input components and turns the
// typed text into the JSON body (money -> integer minor units, numbers -> integers, empty optional fields omitted).
import { html } from "./html.js";
import { field } from "./components.js";
import { lookupField, moneyField, wireLookups, wireMoney, moneyProblem } from "./inputs.js";
import { toMinor, today } from "./format.js";
import { onSubmit, toast, showFormError } from "./dom.js";

// f: {name, label, type: text|textarea|number|money|date|select|lookup|bool, options, required, hint, value, attrs, minor}
export function formFields(prefix, fields, currency = "KES") {
  return fields.map((f) => {
    const id = `${prefix}-${f.name}`,
      common = { id, name: f.name, label: f.label, required: !!f.required, hint: f.hint };
    switch (f.type) {
      case "money":
        return moneyField({ ...common, currency, minor: f.minor ?? null });
      case "lookup":
        return lookupField({ ...common, options: f.options || [], value: f.value ?? "" });
      case "select":
        return field({
          ...common,
          options: [...(f.required ? [] : [{ value: "", label: "(none)" }]), ...(f.options || [])],
          value: f.value ?? "",
        });
      case "bool":
        return field({
          ...common,
          options: [
            { value: "true", label: "Yes" },
            { value: "false", label: "No" },
          ],
          value: String(f.value ?? "false"),
        });
      case "date":
        return field({
          ...common,
          type: "date",
          value: f.value === "today" ? today() : (f.value ?? ""),
        });
      case "number":
        return field({
          ...common,
          type: "number",
          value: f.value ?? "",
          attrs: ` inputmode="numeric" step="1"${f.min !== undefined ? ` min="${f.min}"` : ""}`,
        });
      case "list":
        return field({
          ...common,
          type: "textarea",
          value: Array.isArray(f.value) ? f.value.join("\n") : (f.value ?? ""),
          hint: f.hint || "One item per line.",
        });
      case "decimal":
        return field({ ...common, value: f.value ?? "", attrs: ' inputmode="decimal"' });
      case "json":
        return field({
          ...common,
          type: "textarea",
          value: f.value && typeof f.value === "object" ? JSON.stringify(f.value) : (f.value ?? ""),
        });
      case "textarea":
        return field({ ...common, type: "textarea", value: f.value ?? "" });
      default:
        return field({ ...common, value: f.value ?? "", attrs: f.attrs || "" });
    }
  });
}

// Pure: typed text -> request body. Throws Error with a message a person can act on.
export function bodyFromForm(fields, data, currency = "KES") {
  const out = {};
  for (const f of fields) {
    const raw = String(data[f.name] ?? "").trim();
    if (!raw) {
      if (f.required) throw new Error(`${f.label}: enter a value.`);
      continue;
    }
    if (f.type === "money") {
      const p = moneyProblem(raw, currency);
      if (p) throw new Error(`${f.label}: ${p}`);
      out[f.name] = toMinor(raw, currency);
    } else if (f.type === "number") {
      if (!/^-?\d+$/.test(raw)) throw new Error(`${f.label}: enter a whole number.`);
      out[f.name] = parseInt(raw, 10);
    } else if (f.type === "bool") out[f.name] = raw === "true";
    else if (f.type === "decimal") {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) throw new Error(`${f.label}: enter a number.`);
      out[f.name] = n;
    } else if (f.type === "json") {
      try {
        out[f.name] = JSON.parse(raw);
      } catch {
        throw new Error(`${f.label}: not valid JSON.`);
      }
    } else if (f.type === "list")
      out[f.name] = raw
        .split(/\r?\n|,/)
        .map((x) => x.trim())
        .filter(Boolean);
    else out[f.name] = raw;
  }
  return out;
}

export function mountForm(root, selector, fields, currency, submit) {
  wireLookups(root);
  wireMoney(root);
  onSubmit(root, selector, async (d, form) => {
    await submit(bodyFromForm(fields, d, currency), form);
  });
}

// A <details> panel holding a form: keeps screens short and the form one keystroke away.
export function panelForm({
  id,
  title,
  fields,
  currency,
  submitText = "Save",
  open = false,
  hint,
}) {
  return html`<details class="panel" ${open ? html` open` : ""}>
    <summary><strong>${title}</strong></summary>
    <form id="${id}" class="stack" novalidate>
      ${hint ? html`<p class="hint">${hint}</p>` : ""}${formFields(id, fields, currency)}
      <div class="actions">
        <button class="btn btn-primary" type="submit">${submitText}</button>
      </div>
    </form>
  </details>`;
}

// ---- document lines: product, quantity, unit price ------------------------------------------------------------------
export function lineRow(i, products, currency, { priced = true, v = {} } = {}) {
  return html`<fieldset class="jline" data-dline>
    <legend>Line ${i}</legend>
    ${lookupField({
      id: `dl-p-${i}`,
      name: `product-${i}`,
      label: "Product",
      options: products.map((p) => ({ value: p.id, label: `${p.sku} ${p.name}` })),
      value: v.product_id || "",
    })}
    ${field({
      id: `dl-q-${i}`,
      name: `qty-${i}`,
      label: "Quantity",
      type: "number",
      value: v.qty ?? "",
      attrs: ' inputmode="numeric" min="1" step="1"',
    })}
    ${priced
      ? moneyField({
          id: `dl-u-${i}`,
          name: `unit-${i}`,
          label: "Unit price",
          currency,
          minor: v.unit_minor ?? null,
          hint: "Leave blank to use the product's own price.",
        })
      : ""}
    <button class="btn btn-quiet" type="button" data-remove-dline>Remove line ${i}</button>
  </fieldset>`;
}

export function readLines(root, currency, priced = true) {
  const lines = [];
  [...root.querySelectorAll("[data-dline]")].forEach((f, idx) => {
    const pid = f.querySelector("[data-lookup-for]")?.value || "",
      q = f.querySelector('input[name^="qty-"]')?.value.trim() || "";
    const u = f.querySelector('input[name^="unit-"]')?.value.trim() || "";
    if (!pid && !q && !u) return;
    if (!pid) throw new Error(`Line ${idx + 1}: choose a product.`);
    if (!/^\d+$/.test(q) || parseInt(q, 10) < 1)
      throw new Error(`Line ${idx + 1}: quantity must be a whole number above zero.`);
    const l = { product_id: pid, qty: parseInt(q, 10) };
    if (priced && u) {
      const p = moneyProblem(u, currency);
      if (p) throw new Error(`Line ${idx + 1}: ${p}`);
      l.unit_minor = toMinor(u, currency);
    }
    lines.push(l);
  });
  if (!lines.length) throw new Error("Add at least one line.");
  return lines;
}

export function linesEditor(products, currency, { priced = true } = {}) {
  return html`<div id="dlines">
      ${[1, 2].map((i) => lineRow(i, products, currency, { priced }))}
    </div>
    <div class="actions"><button class="btn" type="button" id="dadd">Add a line</button></div>`;
}

export function mountLines(root, products, currency, { priced = true } = {}) {
  const box = root.querySelector("#dlines");
  let next = 3;
  const wire = (el) => {
    wireLookups(el);
    wireMoney(el);
  };
  wire(root);
  root.querySelector("#dadd").addEventListener("click", () => {
    const t = document.createElement("div");
    t.innerHTML = lineRow(next++, products, currency, { priced }).toString();
    const el = t.firstElementChild;
    box.appendChild(el);
    wire(el);
    el.querySelector("input")?.focus();
  });
  box.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-remove-dline]");
    if (b && box.querySelectorAll("[data-dline]").length > 1) b.closest("[data-dline]").remove();
  });
}

// A one-click action button with optional confirmation and a message; reloads the screen on success.
export function actionButton(label, attrs = "", cls = "btn") {
  return html`<button class="${cls}" type="button" ${attrs}>${label}</button>`;
}

export function wireActions(root, handlers, { onDone, onError } = {}) {
  // A cancelled action re-enables the button and puts focus back: it was disabled while a dialog was open, so the browser had dropped focus.
  root.addEventListener("click", async (ev) => {
    const b = ev.target.closest("[data-act]");
    if (!b) return;
    const h = handlers[b.dataset.act];
    if (!h) return;
    b.disabled = true;
    try {
      const msg = await h(b.dataset, b);
      if (msg === false) {
        b.disabled = false;
        b.focus?.();
        return;
      }
      if (msg) toast(msg);
      if (onDone) onDone();
      else b.disabled = false;
    } catch (e) {
      // no refresh follows, so the button must work again (a second download, say)
      b.disabled = false;
      b.focus?.();
      toast(e.detail || e.message, "error");
      onError?.(e);
    }
  });
}

export { showFormError };
