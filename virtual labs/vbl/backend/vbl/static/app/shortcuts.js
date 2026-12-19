// FE-FND-24: keyboard shortcuts. The rules are pure functions so they can be tested without a browser; installShortcuts() is the only part that touches the page.
//
//   ?               show the list
//   g then d / c / a   go to the dashboard / companies / assessment queue (two keys in a row, like many web apps)
//   /               focus the first search or pick box on the screen
//   Alt+L           add a line (journals and trade documents)
//   Alt+Backspace   remove the last empty line
//   Ctrl+Enter      post or save the form you are typing in (Cmd+Enter on a Mac)
//
// Plain letters never act while a person is typing in a field; only the modifier combinations do. Nothing here posts anything on its own:
// Ctrl+Enter submits through the form's own submit handler (validation, confirmation and the server's rules all still apply).
import { t } from "./i18n.js";

export const GO_TARGETS = { d: "#/", c: "#/companies", a: "#/assessments" };

export const SHORTCUTS = [
  { keys: "?", text: "Show this list" },
  { keys: "g d", text: "Go to the dashboard" },
  { keys: "g c", text: "Go to companies" },
  { keys: "g a", text: "Go to the assessment queue" },
  { keys: "/", text: "Focus the first search or pick box" },
  { keys: "Alt+L", text: "Add a line to the journal or order being typed" },
  { keys: "Alt+Backspace", text: "Remove the last empty line" },
  { keys: "Ctrl+Enter", text: "Save or post the form you are typing in" },
];

const FIELD_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
export function isTyping(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (!FIELD_TAGS.has(el.tagName)) return false;
  return !(
    el.tagName === "INPUT" &&
    ["checkbox", "radio", "button", "submit", "reset"].includes(String(el.type).toLowerCase())
  );
}

// A keyboard event (or a plain object with the same fields) -> the name of the action, or null. `state.pendingG` is the time the last bare "g" was pressed.
export function actionFor(ev, { typing = false, pendingG = 0, now = 0, windowMs = 1200 } = {}) {
  const key = String(ev.key || "");
  const mod = ev.ctrlKey || ev.metaKey;
  if (ev.defaultPrevented) return null;
  if (mod && !ev.altKey && key === "Enter") return typing ? "submit" : null;
  if (ev.altKey && !mod && key.toLowerCase() === "l") return "add-line";
  if (ev.altKey && !mod && key === "Backspace") return "remove-line";
  if (typing || mod || ev.altKey) return null;
  if (key === "?") return "help";
  if (key === "/") return "focus-search";
  if (pendingG && now - pendingG <= windowMs) {
    const k = key.toLowerCase();
    if (k in GO_TARGETS) return "go:" + k;
  }
  if (key.toLowerCase() === "g") return "pending-g";
  return null;
}

// The list shown by "?". Text is escaped by the caller (it is set with textContent).
export function helpRows() {
  return SHORTCUTS.map((s) => ({ keys: s.keys, text: t(s.text) }));
}

function helpDialog() {
  const d = document.createElement("dialog");
  d.className = "confirm shortcuts";
  d.setAttribute("aria-labelledby", "sc-title");
  const h = document.createElement("h2");
  h.id = "sc-title";
  h.textContent = t("Keyboard shortcuts");
  const dl = document.createElement("dl");
  dl.className = "shortcut-list";
  for (const r of helpRows()) {
    const dt = document.createElement("dt");
    const kbd = document.createElement("kbd");
    kbd.textContent = r.keys;
    dt.appendChild(kbd);
    const dd = document.createElement("dd");
    dd.textContent = r.text;
    dl.append(dt, dd);
  }
  const row = document.createElement("div");
  row.className = "actions";
  const close = document.createElement("button");
  close.type = "button";
  close.className = "btn btn-primary";
  close.textContent = t("Close");
  row.appendChild(close);
  d.append(h, dl, row);
  document.body.appendChild(d);
  const opener = document.activeElement;
  const done = () => {
    d.close();
    d.remove();
    opener?.focus?.();
  };
  close.addEventListener("click", done);
  d.addEventListener("cancel", (e) => {
    e.preventDefault();
    done();
  });
  if (typeof d.showModal === "function") {
    d.showModal();
    close.focus();
  } else {
    d.remove();
  }
}

function formOf(el) {
  return el?.closest?.("form") || null;
}

// The line buttons of the journal form (#jadd) and the trade document form (#dadd); the remove buttons (data-remove-line, data-remove-dline) sit on each line.
function addLine(root) {
  const b = root.querySelector("#jadd, #dadd");
  if (!b) return false;
  b.click();
  const rows = root.querySelectorAll("[data-line], [data-dline]");
  rows[rows.length - 1]?.querySelector("input, select")?.focus?.();
  return true;
}
function removeLastEmptyLine(root) {
  const rows = [...root.querySelectorAll("[data-line], [data-dline]")];
  if (rows.length < 2) return false;
  const last = rows[rows.length - 1];
  if (
    [...last.querySelectorAll("input[type=text], input:not([type]), input[type=number]")].some(
      (i) => i.value.trim(),
    )
  )
    return false;
  last.querySelector("[data-remove-line], [data-remove-dline]")?.click();
  return true;
}

export function installShortcuts(
  doc = document,
  go = (hash) => {
    location.hash = hash;
  },
) {
  let pendingG = 0;
  doc.addEventListener("keydown", (ev) => {
    const typing = isTyping(ev.target);
    const act = actionFor(ev, { typing, pendingG, now: Date.now() });
    if (!act) {
      if (!(ev.key === "Shift" || ev.key === "g")) pendingG = 0;
      return;
    }
    if (act === "pending-g") {
      pendingG = Date.now();
      return;
    }
    pendingG = 0;
    const main = doc.getElementById("main");
    if (act === "help") {
      ev.preventDefault();
      helpDialog();
    } else if (act.startsWith("go:")) {
      ev.preventDefault();
      go(GO_TARGETS[act.slice(3)]);
    } else if (act === "focus-search") {
      const el = main?.querySelector("[data-lookup], input[type=search], #q");
      if (el) {
        ev.preventDefault();
        el.focus();
      }
    } else if (act === "add-line") {
      if (main && addLine(main)) ev.preventDefault();
    } else if (act === "remove-line") {
      if (main && removeLastEmptyLine(main)) ev.preventDefault();
    } else if (act === "submit") {
      const f = formOf(ev.target);
      if (f && typeof f.requestSubmit === "function") {
        ev.preventDefault();
        f.requestSubmit();
      }
    }
  });
}
