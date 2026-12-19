import { lt } from '../learn/i18n.js';
// Pure accessibility logic (batch 11): WCAG contrast maths, accessible-name calculation, focus-order and keyboard audit, a live-region announcer queue, text-size steps. No DOM access at import time.

// ---- colour and contrast (WCAG 2.2 relative luminance)
const NAMED = { white: '#ffffff', black: '#000000', red: '#ff0000', transparent: null };
export function parseColor(s) {
  s = String(s ?? '')
    .trim()
    .toLowerCase();
  if (s in NAMED) return NAMED[s] ? parseColor(NAMED[s]) : null;
  let m = /^#([0-9a-f]{3,4})$/.exec(s);
  if (m) {
    const h = m[1];
    return {
      r: parseInt(h[0] + h[0], 16),
      g: parseInt(h[1] + h[1], 16),
      b: parseInt(h[2] + h[2], 16),
      a: h[3] ? parseInt(h[3] + h[3], 16) / 255 : 1,
    };
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m)
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
      a: m[2] ? parseInt(m[2], 16) / 255 : 1,
    };
  m = /^rgba?\(\s*([\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)(?:[ ,/]+([\d.]+%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  return null;
}
export const blend = (fg, bg) => ({
  r: fg.r * fg.a + bg.r * (1 - fg.a),
  g: fg.g * fg.a + bg.g * (1 - fg.a),
  b: fg.b * fg.a + bg.b * (1 - fg.a),
  a: 1,
});
export function luminance({ r, g, b }) {
  const f = v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(fg, bg) {
  const F = typeof fg === 'string' ? parseColor(fg) : fg,
    B0 = typeof bg === 'string' ? parseColor(bg) : bg;
  if (!F || !B0) return null;
  const B = B0.a < 1 ? blend(B0, { r: 255, g: 255, b: 255, a: 1 }) : B0;
  const FF = F.a < 1 ? blend(F, B) : F;
  const a = luminance(FF),
    b = luminance(B);
  const hi = Math.max(a, b),
    lo = Math.min(a, b);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}
export function wcagLevel(ratio, { large = false, ui = false } = {}) {
  if (ratio === null) return 'unknown';
  const aa = ui ? 3 : large ? 3 : 4.5,
    aaa = ui ? 4.5 : large ? 4.5 : 7;
  return ratio >= aaa ? 'AAA' : ratio >= aa ? 'AA' : 'fail';
}
// the nearest colour to `fg` (moved along lightness) that reaches `target` against `bg`
export function fixForeground(fg, bg, target = 4.5) {
  const F = parseColor(fg),
    B = parseColor(bg);
  if (!F || !B) return null;
  const toHex = c =>
    '#' +
    [c.r, c.g, c.b]
      .map(x =>
        Math.round(Math.max(0, Math.min(255, x)))
          .toString(16)
          .padStart(2, '0'),
      )
      .join('');
  const walk = to => {
    for (let i = 0; i <= 100; i++) {
      const t = i / 100,
        c = { r: F.r + (to - F.r) * t, g: F.g + (to - F.g) * t, b: F.b + (to - F.b) * t, a: 1 };
      if (contrast(c, B) >= target) return { hex: toHex(c), steps: i };
    }
    return null;
  };
  const up = walk(255),
    down = walk(0);
  const pick = [up, down].filter(Boolean).sort((a, b) => a.steps - b.steps)[0];
  if (pick) return pick.hex;
  return contrast('#000000', B) >= contrast('#ffffff', B) ? '#000000' : '#ffffff';
}

// ---- accessible name, simplified from the accname algorithm (what the browser would announce)
export function accessibleName(n = {}, byId = {}) {
  const clean = s =>
    String(s ?? '')
      .replace(/\s+/g, ' ')
      .trim();
  if (n.labelledby) {
    const t = String(n.labelledby)
      .split(/\s+/)
      .map(id => clean(byId[id]?.text))
      .filter(Boolean)
      .join(' ');
    if (t) return { name: t, source: 'aria-labelledby' };
  }
  if (clean(n.ariaLabel)) return { name: clean(n.ariaLabel), source: 'aria-label' };
  if (n.tag === 'img' || n.tag === 'area' || (n.tag === 'input' && n.type === 'image')) {
    if (n.alt !== undefined && n.alt !== null) return { name: clean(n.alt), source: 'alt' };
  }
  if (n.labelText && clean(n.labelText)) return { name: clean(n.labelText), source: 'label' };
  if (
    ['button', 'a', 'summary'].includes(n.tag) ||
    ['button', 'link', 'tab', 'menuitem', 'checkbox', 'switch'].includes(n.role)
  ) {
    if (clean(n.text)) return { name: clean(n.text), source: 'content' };
    if (clean(n.imgAlt)) return { name: clean(n.imgAlt), source: 'content-img' };
  }
  if (n.tag === 'input' && ['button', 'submit', 'reset'].includes(n.type) && clean(n.value))
    return { name: clean(n.value), source: 'value' };
  if (clean(n.title)) return { name: clean(n.title), source: 'title' };
  if (clean(n.placeholder)) return { name: clean(n.placeholder), source: 'placeholder' };
  return { name: '', source: 'none' };
}
const INTERACTIVE = new Set(['button', 'a', 'input', 'select', 'textarea', 'summary']);
const ROLE_INTERACTIVE = new Set([
  'button',
  'link',
  'tab',
  'menuitem',
  'checkbox',
  'radio',
  'switch',
  'slider',
  'textbox',
  'combobox',
  'option',
]);
export const isInteractive = n =>
  (INTERACTIVE.has(n.tag) && !(n.tag === 'a' && !n.href) && n.type !== 'hidden') ||
  ROLE_INTERACTIVE.has(n.role) ||
  n.contentEditable === true;
// names for every interactive node; suggests a label for what has none, from nearby text, the icon file name or the id
export function nameAudit(nodes, byId = {}) {
  const missing = [],
    weak = [];
  const GENERIC = /^(click here|button|link|icon|image|more|\.\.\.|x)$/i;
  for (const n of nodes || []) {
    if (n.hidden || !isInteractive(n)) continue;
    const { name, source } = accessibleName(n, byId);
    if (!name) missing.push({ ref: n.ref, tag: n.tag, role: n.role || null, suggestion: suggestName(n) });
    else if (GENERIC.test(name) || source === 'placeholder') weak.push({ ref: n.ref, name, source });
  }
  return { checked: (nodes || []).filter(n => !n.hidden && isInteractive(n)).length, missing, weak };
}
export function suggestName(n) {
  const id = String(n.id || n.className || n.icon || '').toLowerCase();
  const map = [
    [/mute|mic/, 'Microphone'],
    [/cam|video/, 'Camera'],
    [/close|dismiss|cancel/, 'Close'],
    [/send/, 'Send'],
    [/share|screen/, 'Share screen'],
    [/hand|raise/, 'Raise hand'],
    [/chat/, 'Chat'],
    [/search/, 'Search'],
    [/menu|burger/, 'Menu'],
    [/next/, 'Next'],
    [/prev|back/, 'Back'],
    [/play/, 'Play'],
    [/pause/, 'Pause'],
    [/settings|gear|cog/, 'Settings'],
  ];
  for (const [re, label] of map) if (re.test(id)) return label;
  return n.nearText ? String(n.nearText).trim().slice(0, 40) : null;
}
// focus order: nodes in DOM order with tabindex and layout rect
export function focusAudit(nodes) {
  const issues = [];
  const tab = (nodes || []).filter(n => !n.hidden && !n.disabled);
  for (const n of tab) {
    const ti = n.tabindex;
    if (ti > 0)
      issues.push({
        ref: n.ref,
        code: 'positive_tabindex',
        message: lt('tabindex above 0 forces an unnatural focus order'),
      });
    if (!isInteractive(n) && n.hasClickHandler && !(ti >= 0))
      issues.push({
        ref: n.ref,
        code: 'click_not_focusable',
        message: lt('a clickable element cannot be reached by keyboard'),
      });
    if (!isInteractive(n) && n.hasClickHandler && !n.role)
      issues.push({ ref: n.ref, code: 'click_without_role', message: lt('a clickable element has no role') });
    if (n.outlineNone && !n.focusStyle)
      issues.push({
        ref: n.ref,
        code: 'focus_ring_removed',
        message: lt('the focus outline is removed with no replacement'),
      });
  }
  const seq = tab
    .filter(n => isInteractive(n) && !(n.tabindex < 0))
    .map(n => n.rect)
    .filter(Boolean);
  let backjumps = 0;
  for (let i = 1; i < seq.length; i++) if (seq[i].y + 20 < seq[i - 1].y) backjumps++;
  if (backjumps > 3)
    issues.push({
      ref: null,
      code: 'visual_order_mismatch',
      message: backjumps + ' places where focus jumps up the page',
    });
  return { checked: tab.length, issues };
}
// roving-tabindex keyboard handling for a composite (tabs, toolbar, list): returns the next index for a key
export function rovingKey(key, index, count, { orientation = 'horizontal', wrap = true } = {}) {
  if (!count) return index;
  const next = orientation === 'vertical' ? 'ArrowDown' : 'ArrowRight',
    prev = orientation === 'vertical' ? 'ArrowUp' : 'ArrowLeft';
  if (key === next) return index + 1 >= count ? (wrap ? 0 : index) : index + 1;
  if (key === prev) return index - 1 < 0 ? (wrap ? count - 1 : index) : index - 1;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return index;
}

// ---- live-region announcer: coalesces bursts, drops repeats, never reads more than N messages per window, assertive messages jump the queue
export class Announcer {
  constructor({ dedupeMs = 4000, maxPerWindow = 4, windowMs = 10000, minGapMs = 800 } = {}) {
    this.o = { dedupeMs, maxPerWindow, windowMs, minGapMs };
    this.q = [];
    this.seen = new Map();
    this.sent = [];
    this.lastAt = -1e9;
  }
  push(text, { level = 'polite', key = text, now = Date.now() } = {}) {
    text = String(text ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return false;
    const prev = this.seen.get(key);
    if (prev !== undefined && now - prev < this.o.dedupeMs) return false;
    this.seen.set(key, now);
    const item = { text, level, key, at: now };
    if (level === 'assertive') this.q.unshift(item);
    else {
      const dup = this.q.findIndex(x => x.key === key);
      if (dup >= 0) this.q.splice(dup, 1);
      this.q.push(item);
      if (this.q.length > 12) this.q.splice(0, this.q.length - 12);
    }
    return true;
  }
  next(now = Date.now()) {
    this.sent = this.sent.filter(t => now - t < this.o.windowMs);
    if (!this.q.length) return null;
    const head = this.q[0];
    if (head.level !== 'assertive') {
      if (now - this.lastAt < this.o.minGapMs || this.sent.length >= this.o.maxPerWindow) return null;
    }
    const it = this.q.shift();
    this.sent.push(now);
    this.lastAt = now;
    for (const [k, t] of this.seen) if (now - t > 60000) this.seen.delete(k);
    return it;
  }
  get pending() {
    return this.q.length;
  }
}
// ---- text size
export const TEXT_STEPS = [0.85, 1, 1.15, 1.3, 1.5, 1.75, 2];
export const stepText = (cur, dir) => {
  const i = TEXT_STEPS.indexOf(cur);
  const j = Math.max(0, Math.min(TEXT_STEPS.length - 1, (i < 0 ? 1 : i) + dir));
  return TEXT_STEPS[j];
};
export const snapText = v => TEXT_STEPS.reduce((b, x) => (Math.abs(x - v) < Math.abs(b - v) ? x : b), 1);
