// Keyboard shortcuts. Single keys ("/", "?"), chords ("ctrl+k") and two-key sequences ("g d").
const bindings = [];
let seq = "";
let seqTimer = null;

const typing = (el) =>
  !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

function comboOf(e) {
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push("mod");
  if (e.altKey) parts.push("alt");
  if (e.shiftKey && e.key.length > 1) parts.push("shift");
  parts.push(e.key.length === 1 ? e.key.toLowerCase() : e.key.toLowerCase());
  return parts.join("+");
}

export function bind(keys, description, handler, { allowTyping = false, group = "General" } = {}) {
  const b = { keys, description, handler, allowTyping, group };
  bindings.push(b);
  return () => {
    const i = bindings.indexOf(b);
    if (i >= 0) bindings.splice(i, 1);
  };
}

export const listBindings = () =>
  bindings.map(({ keys, description, group }) => ({ keys, description, group }));

function onKeydown(e) {
  if (e.defaultPrevented || e.isComposing) return;
  const combo = comboOf(e);
  const inField = typing(e.target);
  // direct combos (mod+k, ?, /, escape) first
  for (const b of bindings) {
    if (b.keys !== combo || b.keys.includes(" ")) continue;
    if (inField && !b.allowTyping && !combo.startsWith("mod")) continue;
    e.preventDefault();
    b.handler(e);
    seq = "";
    return;
  }
  if (inField || e.ctrlKey || e.metaKey || e.altKey) return;
  // two-key sequences
  seq = seq ? `${seq} ${combo}` : combo;
  clearTimeout(seqTimer);
  seqTimer = setTimeout(() => {
    seq = "";
  }, 900);
  const hit = bindings.find((b) => b.keys === seq);
  if (hit) {
    e.preventDefault();
    hit.handler(e);
    seq = "";
  } else if (!bindings.some((b) => b.keys.startsWith(`${seq} `))) seq = "";
}

export function startShortcuts() {
  document.addEventListener("keydown", onKeydown);
  return () => document.removeEventListener("keydown", onKeydown);
}

export const prettyKeys = (keys) =>
  keys
    .split(" ")
    .map((k) =>
      k
        .replace("mod", navigator.platform.includes("Mac") ? "⌘" : "Ctrl")
        .replace("escape", "Esc")
        .replace("enter", "Enter"),
    )
    .join(" then ");
