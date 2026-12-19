// Small DOM toolkit: element builder, SVG builder, helpers for mounting and cleaning up.
// No framework: every view builds real elements and wires real events.

const SVG_NS = 'http://www.w3.org/2000/svg';

function applyAttrs(el, attrs) {
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class')
      el.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'value' && 'value' in el) el.value = value;
    else if (key === 'checked' && 'checked' in el) el.checked = !!value;
    else if (key === 'selected' && 'selected' in el) el.selected = !!value;
    else if (key === 'disabled' && 'disabled' in el) el.disabled = !!value;
    else if (key.startsWith('on') && typeof value === 'function')
      el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
}

function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
}

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  applyAttrs(el, attrs);
  append(el, kids);
  return el;
}

export function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.setAttribute('class', value);
    else el.setAttribute(key, String(value));
  }
  append(el, kids);
  return el;
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

// Replace the children of a container and return it.
export function mount(el, ...kids) {
  clear(el);
  append(el, kids);
  return el;
}

export const qs = (sel, root = document) => root.querySelector(sel);
export const qsa = (sel, root = document) => [...root.querySelectorAll(sel)];

// Collects cleanup callbacks so a view can release timers, listeners and streams in one call.
export function scope() {
  const fns = [];
  return {
    add(fn) {
      if (typeof fn === 'function') fns.push(fn);
      return fn;
    },
    interval(fn, ms) {
      const id = setInterval(fn, ms);
      fns.push(() => clearInterval(id));
      return id;
    },
    timeout(fn, ms) {
      const id = setTimeout(fn, ms);
      fns.push(() => clearTimeout(id));
      return id;
    },
    listen(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      fns.push(() => target.removeEventListener(type, fn, opts));
    },
    dispose() {
      while (fns.length) {
        try {
          fns.pop()();
        } catch (e) {
          console.error('cleanup failed', e);
        }
      }
    },
  };
}

// Debounce used by search boxes and autosave.
export function debounce(fn, ms = 250) {
  let t;
  const wrapped = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  wrapped.cancel = () => clearTimeout(t);
  return wrapped;
}

export function download(name, data, type = 'application/octet-stream') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    /* fall through */
  }
  const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }, text);
  document.body.append(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

// Live region used to speak status changes to screen readers.
export function announce(message, politeness = 'polite') {
  const el = document.getElementById('live');
  if (!el) return;
  el.setAttribute('aria-live', politeness);
  el.textContent = '';
  setTimeout(() => {
    el.textContent = message;
  }, 30);
}

export function focusFirst(root) {
  const target = root.querySelector('[autofocus], h1, h2, input, select, textarea, button, a[href]');
  if (target) {
    if (!target.hasAttribute('tabindex') && !/^(INPUT|SELECT|TEXTAREA|BUTTON|A)$/.test(target.tagName))
      target.setAttribute('tabindex', '-1');
    target.focus({ preventScroll: false });
  }
}
