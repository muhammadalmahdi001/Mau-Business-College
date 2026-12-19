// Tiny DOM helpers. Everything is built with createElement/textContent, so user-supplied text can
// never become markup. The only sanctioned way to insert markup is setSafeSvg() (see sanitize.mjs).
const SVG_NS = "http://www.w3.org/2000/svg";
const BOOL_PROPS = new Set([
  "disabled",
  "checked",
  "selected",
  "readOnly",
  "required",
  "multiple",
  "autofocus",
  "open",
  "hidden",
  "draggable",
]);
const PROP_ATTRS = new Set([
  "value",
  "checked",
  "selected",
  "disabled",
  "readOnly",
  "indeterminate",
]);

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

function classNames(v) {
  if (!v) return "";
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return v.map(classNames).filter(Boolean).join(" ");
  return Object.entries(v)
    .filter(([, on]) => on)
    .map(([k]) => k)
    .join(" ");
}

function applyProps(el, props, isSvg) {
  for (const [key, val] of Object.entries(props || {})) {
    if (val === undefined || val === null || val === false) {
      if (BOOL_PROPS.has(key) && key in el) el[key] = false;
      continue;
    }
    if (key === "class" || key === "className") el.setAttribute("class", classNames(val));
    else if (key === "style") {
      if (typeof val === "string") el.setAttribute("style", val);
      else
        for (const [k, v] of Object.entries(val))
          k.startsWith("--") ? el.style.setProperty(k, v) : (el.style[k] = v);
    } else if (key === "dataset") Object.assign(el.dataset, val);
    else if (key.startsWith("on") && typeof val === "function")
      el.addEventListener(key.slice(2).toLowerCase(), val);
    else if (key === "ref" && typeof val === "function") val(el);
    else if (!isSvg && PROP_ATTRS.has(key)) el[key] = val;
    else if (BOOL_PROPS.has(key)) el.setAttribute(key, "");
    else el.setAttribute(key, val === true ? "" : String(val));
  }
}

function appendChildren(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false || c === true) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

/** h('div', {class: 'x', onClick: fn}, 'text', childNode, [more]) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  applyProps(el, props, false);
  appendChildren(el, children);
  return el;
}

export function s(tag, props, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  applyProps(el, props, true);
  appendChildren(el, children);
  return el;
}

export const frag = (...children) => {
  const f = document.createDocumentFragment();
  appendChildren(f, children);
  return f;
};

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Replace the contents of `root` with `...nodes`. */
export function mount(root, ...nodes) {
  clear(root);
  appendChildren(root, nodes);
  return root;
}

export const text = (s2) => document.createTextNode(String(s2 ?? ""));

/** Event delegation: handler runs for events whose target is inside an element matching `sel`. */
export function delegate(root, type, sel, handler) {
  const fn = (e) => {
    const t = e.target instanceof Element ? e.target.closest(sel) : null;
    if (t && root.contains(t)) handler(e, t);
  };
  root.addEventListener(type, fn);
  return () => root.removeEventListener(type, fn);
}

/** Add listeners and get one function that removes them all. */
export function listen(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

export function visible(el, on) {
  el.hidden = !on;
  return el;
}

export function setBusy(btn, busy, label) {
  if (busy) {
    btn.dataset.label = btn.textContent;
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    if (label) btn.textContent = label;
  } else {
    btn.disabled = false;
    btn.removeAttribute("aria-busy");
    if (btn.dataset.label !== undefined) {
      btn.textContent = btn.dataset.label;
      delete btn.dataset.label;
    }
  }
}
