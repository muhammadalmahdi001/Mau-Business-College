// Schema-driven forms. A VTL feature declares fields {name, type: text|number|json|area, default,
// label, options?}. We render the right control, validate on the client with the same rules the
// server applies (so mistakes are caught before a round trip), and keep values as the strings the
// server expects.
import { h } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { readFileText, uid } from "./util.mjs";

const CHOICES = /^\s*[\w.-]+(\s*\|\s*[\w.-]+)+\s*$/;

/** A text field whose label reads "a | b | c" is really a choice: show a select. */
export function choicesOf(f) {
  if (Array.isArray(f.options) && f.options.length) return f.options.map(String);
  if (f.type === "text" && typeof f.label === "string" && CHOICES.test(f.label))
    return f.label.split("|").map((x) => x.trim());
  return null;
}

export function defaultText(f) {
  const v = f.default;
  if (v === null || v === undefined) return "";
  if (f.type === "json") return typeof v === "string" ? v : JSON.stringify(v, null, 2);
  return String(v);
}

export function defaultsOf(fields) {
  return Object.fromEntries(fields.map((f) => [f.name, defaultText(f)]));
}

/** Returns an error message or null. */
export function validateField(f, raw) {
  const v = raw ?? "";
  if (f.type === "number") {
    if (String(v).trim() === "") return null; // empty → the server substitutes the default
    return Number.isFinite(Number(v)) ? null : `${f.name} must be a number`;
  }
  if (f.type === "json") {
    if (String(v).trim() === "") return null;
    try {
      JSON.parse(v);
      return null;
    } catch (e) {
      return `Not valid JSON: ${e.message}`;
    }
  }
  return null;
}

function labelText(f, choices) {
  return choices || f.label === f.name || !f.label ? "" : f.label;
}

function jsonTools(input, setError) {
  const apply = (fn) => () => {
    try {
      input.value = fn(JSON.parse(input.value || "null"));
      setError(null);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    } catch (e) {
      setError(`Not valid JSON: ${e.message}`);
    }
  };
  return h(
    "div",
    { class: "json-tools" },
    h(
      "button",
      { type: "button", class: "btn sm", onClick: apply((v) => JSON.stringify(v, null, 2)) },
      "Format",
    ),
    h(
      "button",
      { type: "button", class: "btn sm", onClick: apply((v) => JSON.stringify(v)) },
      "Minify",
    ),
    h(
      "button",
      {
        type: "button",
        class: "btn sm ghost",
        onClick: () => {
          try {
            JSON.parse(input.value || "null");
            setError(null);
          } catch (e) {
            setError(`Not valid JSON: ${e.message}`);
          }
        },
      },
      "Check",
    ),
  );
}

function fileLoader(input) {
  const id = uid("file");
  const pick = h("input", {
    type: "file",
    id,
    class: "sr-only",
    accept: ".csv,.txt,.json,.tsv,.log,.md",
    onChange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 1_500_000) {
        input.dispatchEvent(
          new CustomEvent("formerror", { detail: "That file is larger than 1.5 MB." }),
        );
        return;
      }
      input.value = await readFileText(f);
      input.dispatchEvent(new Event("input", { bubbles: true }));
      e.target.value = "";
    },
  });
  return h("label", { class: "btn sm", for: id }, icon("upload", { size: 14 }), "Load file", pick);
}

/**
 * buildForm(fields, { values, onChange }) → { el, getValues, setValues, validate, focusFirst }
 */
export function buildForm(fields, { values = {}, onChange } = {}) {
  const el = h("div", { class: "form" });
  const controls = new Map();
  const errors = new Map();

  const setError = (name, msg) => {
    const slot = errors.get(name);
    const c = controls.get(name);
    if (!slot || !c) return;
    slot.textContent = msg || "";
    if (msg) c.setAttribute("aria-invalid", "true");
    else c.removeAttribute("aria-invalid");
  };

  for (const f of fields) {
    const id = uid(`f-${f.name}`);
    const choices = choicesOf(f);
    const initial = values[f.name] !== undefined ? String(values[f.name]) : defaultText(f);
    let control;
    if (choices) {
      control = h(
        "select",
        { class: "select", id, name: f.name },
        choices.map((o) => h("option", { value: o, selected: o === initial }, o)),
      );
      if (!choices.includes(initial) && initial)
        control.append(h("option", { value: initial, selected: true }, initial));
    } else if (f.type === "json" || f.type === "area") {
      const lines = initial.split("\n").length;
      control = h(
        "textarea",
        {
          class: "textarea mono",
          id,
          name: f.name,
          rows: Math.min(14, Math.max(4, lines + 1)),
          spellcheck: "false",
          autocapitalize: "off",
        },
        initial,
      );
    } else if (f.type === "number") {
      control = h("input", {
        class: "input",
        id,
        name: f.name,
        type: "number",
        step: "any",
        inputmode: "decimal",
        value: initial,
      });
    } else {
      control = h("input", {
        class: "input",
        id,
        name: f.name,
        type: "text",
        value: initial,
        autocomplete: "off",
        spellcheck: "false",
      });
    }
    controls.set(f.name, control);
    const errSlot = h("div", { class: "field-error", id: `${id}-err`, role: "alert" });
    errors.set(f.name, errSlot);
    control.setAttribute("aria-describedby", `${id}-err`);
    control.addEventListener("input", () => {
      setError(f.name, validateField(f, control.value));
      onChange?.(getValues(), f.name);
    });
    control.addEventListener("change", () => onChange?.(getValues(), f.name));
    control.addEventListener("formerror", (e) => setError(f.name, e.detail));
    const extra = [];
    if (f.type === "json") extra.push(jsonTools(control, (m) => setError(f.name, m)));
    if (f.type === "area" && !choices)
      extra.push(h("div", { class: "json-tools" }, fileLoader(control)));
    const hint = labelText(f, choices);
    el.append(
      h(
        "div",
        { class: "field" },
        h(
          "label",
          { class: "label", for: id },
          f.name,
          " ",
          hint && h("span", { class: "opt" }, `· ${hint}`),
        ),
        control,
        ...extra,
        errSlot,
      ),
    );
  }

  function getValues() {
    return Object.fromEntries([...controls].map(([k, c]) => [k, c.value]));
  }
  function setValues(v) {
    for (const [k, c] of controls)
      if (k in v && v[k] !== undefined) {
        c.value =
          typeof v[k] === "object" && v[k] !== null
            ? JSON.stringify(v[k], null, 2)
            : String(v[k] ?? "");
        setError(k, null);
      }
    onChange?.(getValues(), null);
  }
  function validate() {
    let first = null;
    for (const f of fields) {
      const msg = validateField(f, controls.get(f.name).value);
      setError(f.name, msg);
      if (msg && !first) first = controls.get(f.name);
    }
    if (first) first.focus();
    return !first;
  }
  return {
    el,
    getValues,
    setValues,
    validate,
    controls,
    focusFirst: () => controls.values().next().value?.focus(),
  };
}
