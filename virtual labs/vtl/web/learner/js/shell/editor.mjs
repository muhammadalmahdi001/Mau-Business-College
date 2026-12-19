// Small tabbed code editor: textarea over a highlighted <pre>, line numbers, auto-indent, Tab/Shift+Tab, Ctrl+S to save with
// conflict detection (etag), Ctrl+Enter to run the file in the terminal. No dependencies; files up to the service's edit limit.
import { h, clear } from "../lib/dom.mjs";
import { confirmDialog } from "../lib/modal.mjs";
import * as toast from "../lib/toast.mjs";
import { bytes } from "../lib/format.mjs";
import { term } from "./client.mjs";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const KW = {
  python:
    "and as assert async await break class continue def del elif else except finally for from global if import in is lambda None nonlocal not or pass raise return True False try while with yield self print",
  javascript:
    "async await break case catch class const continue default delete do else export extends finally for from function if import in instanceof let new null of return static super switch this throw try typeof undefined var void while yield true false",
  shell:
    "if then else elif fi for while do done case esac function in echo cd export source alias exit return local set unset",
  sql: "select from where group by order having join left right inner outer on as insert into values update set delete create table drop alter and or not null limit distinct union",
  json: "true false null",
};
const alias = {
  typescript: "javascript",
  c: "javascript",
  cpp: "javascript",
  java: "javascript",
  go: "javascript",
  rust: "javascript",
  r: "python",
  toml: "shell",
  ini: "shell",
  yaml: "shell",
};

// Single-pass tokenizer: comments, strings, numbers, keywords. Good enough for reading and light editing.
function highlight(code, lang) {
  const l = alias[lang] || lang;
  if (!KW[l] && l !== "markdown" && l !== "css" && l !== "html") return esc(code);
  if (l === "markdown") {
    return code
      .split("\n")
      .map((ln) => {
        const e = esc(ln);
        if (/^#{1,6}\s/.test(ln)) return `<span class="tk-h">${e}</span>`;
        if (/^\s*([-*]|\d+\.)\s/.test(ln))
          return e.replace(/^(\s*)([-*]|\d+\.)/, '$1<span class="tk-k">$2</span>');
        if (/^```/.test(ln)) return `<span class="tk-c">${e}</span>`;
        return e.replace(/`[^`]+`/g, (m) => `<span class="tk-s">${m}</span>`);
      })
      .join("\n");
  }
  const kw = new Set((KW[l] || "").split(" "));
  const comment =
    l === "python" || l === "shell"
      ? "#[^\\n]*"
      : l === "sql"
        ? "--[^\\n]*"
        : l === "css"
          ? "/\\*[\\s\\S]*?\\*/"
          : "//[^\\n]*|/\\*[\\s\\S]*?\\*/";
  const re = new RegExp(
    `(${comment})|("(?:[^"\\\\\\n]|\\\\.)*"|'(?:[^'\\\\\\n]|\\\\.)*'|\`(?:[^\`\\\\]|\\\\.)*\`)|(\\b\\d[\\d_.]*\\b)|([A-Za-z_$][\\w$]*)`,
    "g",
  );
  let out = "";
  let last = 0;
  let m;
  while ((m = re.exec(code))) {
    out += esc(code.slice(last, m.index));
    const t = esc(m[0]);
    if (m[1]) out += `<span class="tk-c">${t}</span>`;
    else if (m[2]) out += `<span class="tk-s">${t}</span>`;
    else if (m[3]) out += `<span class="tk-n">${t}</span>`;
    else if (kw.has(m[4]) || (kw.has(m[4].toLowerCase()) && l === "sql"))
      out += `<span class="tk-k">${t}</span>`;
    else if (
      l === "python" &&
      /^(def|class)\s*$/.test(code.slice(Math.max(0, m.index - 6), m.index))
    )
      out += `<span class="tk-f">${t}</span>`;
    else out += t;
    last = m.index + m[0].length;
  }
  return out + esc(code.slice(last));
}

export function createEditor({ onRun, onClose, onActive } = {}) {
  const docs = new Map();
  let active = null;

  const tabs = h("div", { class: "ed-tabs", role: "tablist" });
  const gutter = h("div", { class: "ed-gutter", "aria-hidden": "true" });
  const pre = h("pre", { class: "ed-hl", "aria-hidden": "true" });
  const ta = h("textarea", {
    class: "ed-ta",
    spellcheck: "false",
    autocapitalize: "off",
    autocomplete: "off",
    wrap: "off",
    "aria-label": "File contents",
  });
  const stage = h("div", { class: "ed-stage" }, gutter, h("div", { class: "ed-code" }, pre, ta));
  const info = h("div", { class: "ed-info" });
  const note = h("div", { class: "ed-note", hidden: true });
  const empty = h(
    "div",
    { class: "ed-empty" },
    h("p", null, "Open a file from the explorer, or create one."),
    h("p", { class: "muted" }, "Ctrl+S saves · Ctrl+Enter runs the file in the terminal"),
  );
  const root = h("div", { class: "ed" }, tabs, note, stage, info, empty);

  const dirty = (d) => d.content !== d.saved;

  function paintTabs() {
    clear(tabs);
    for (const [path, d] of docs) {
      tabs.append(
        h(
          "div",
          {
            class: ["ed-tab", path === active && "on", dirty(d) && "dirty"],
            role: "tab",
            "aria-selected": String(path === active),
            title: path,
            onClick: () => activate(path),
          },
          h("span", { class: "ed-tab-name" }, path.split("/").pop()),
          dirty(d) ? h("span", { class: "ed-dot", title: "Unsaved changes" }, "●") : null,
          h(
            "button",
            {
              class: "ed-x",
              type: "button",
              "aria-label": `Close ${path}`,
              onClick: (e) => {
                e.stopPropagation();
                closeDoc(path);
              },
            },
            "×",
          ),
        ),
      );
    }
    root.classList.toggle("has-doc", docs.size > 0);
  }

  function paintBody() {
    const d = docs.get(active);
    if (!d) return;
    const code = d.content;
    pre.innerHTML = `${highlight(code, d.language)}\n`;
    const n = code.split("\n").length;
    if (gutter.childElementCount !== n)
      gutter.innerHTML = Array.from({ length: n }, (_, i) => `<div>${i + 1}</div>`).join("");
    info.textContent = `${d.language} · ${bytes(new Blob([code]).size)} · ${n} line${n === 1 ? "" : "s"}${dirty(d) ? " · unsaved" : ""}`;
    paintTabs();
  }

  function syncScroll() {
    pre.style.transform = `translate(${-ta.scrollLeft}px, ${-ta.scrollTop}px)`;
    gutter.style.transform = `translateY(${-ta.scrollTop}px)`;
  }

  function activate(path, line) {
    if (active && docs.has(active)) {
      const cur = docs.get(active);
      cur.scroll = [ta.scrollTop, ta.scrollLeft];
      cur.sel = [ta.selectionStart, ta.selectionEnd];
    }
    active = path;
    const d = docs.get(path);
    ta.value = d.content;
    ta.readOnly = !!d.readonly;
    note.hidden = !d.note;
    note.textContent = d.note || "";
    paintBody();
    ta.scrollTop = d.scroll?.[0] || 0;
    ta.scrollLeft = d.scroll?.[1] || 0;
    syncScroll();
    if (line) goTo(line);
    else if (d.sel) ta.setSelectionRange(...d.sel);
    onActive?.(path);
  }

  function goTo(line) {
    const lines = ta.value.split("\n");
    const idx = lines.slice(0, Math.max(0, line - 1)).reduce((a, l) => a + l.length + 1, 0);
    ta.focus();
    ta.setSelectionRange(idx, idx + (lines[line - 1]?.length || 0));
    const lh = parseFloat(getComputedStyle(ta).lineHeight) || 20;
    ta.scrollTop = Math.max(0, (line - 4) * lh);
    syncScroll();
  }

  async function open(path, line) {
    if (docs.has(path)) {
      activate(path, line);
      return;
    }
    let r;
    try {
      r = await term.read(path);
    } catch (e) {
      toast.fail("Cannot open file", e.message);
      return;
    }
    const d = {
      content: r.content ?? "",
      saved: r.content ?? "",
      etag: r.etag,
      language: r.language || "text",
      scroll: [0, 0],
    };
    if (r.binary) {
      d.readonly = true;
      d.content = d.saved = "(binary file)";
      d.note = "This looks like a binary file, so it is not shown. Use Download from the explorer.";
    }
    if (r.tooLarge) {
      d.readonly = true;
      d.content = d.saved = "(file too large for the editor)";
      d.note = `This file is ${bytes(r.size)}. The editor opens files up to ${bytes(r.limit)}; use the terminal (less, head, tail) to read it.`;
    }
    docs.set(path, d);
    activate(path, line);
  }

  async function save(path = active) {
    const d = docs.get(path);
    if (!d || d.readonly) return false;
    if (!dirty(d)) return true;
    try {
      const r = await term.write(path, d.content, d.etag);
      d.saved = d.content;
      d.etag = r.etag;
      paintBody();
      return true;
    } catch (e) {
      if (e.status === 409) {
        const overwrite = await confirmDialog({
          title: "This file changed elsewhere",
          message:
            "It was modified (for example from the terminal) after you opened it. Overwrite it with what is in the editor?",
          confirmLabel: "Overwrite",
          cancelLabel: "Keep theirs",
        });
        if (overwrite) {
          d.etag = undefined;
          return save(path);
        }
        await reload(path);
        return false;
      }
      toast.fail("Could not save", e.message);
      return false;
    }
  }

  async function reload(path = active) {
    const d = docs.get(path);
    if (!d) return;
    try {
      const r = await term.read(path);
      d.content = d.saved = r.content ?? "";
      d.etag = r.etag;
      if (path === active) {
        ta.value = d.content;
        paintBody();
      }
    } catch (e) {
      if (e.status === 404) {
        closeDoc(path, true);
      } else toast.fail("Reload failed", e.message);
    }
  }

  async function closeDoc(path, force = false) {
    const d = docs.get(path);
    if (!d) return;
    if (!force && dirty(d)) {
      const discard = await confirmDialog({
        title: `Close ${path.split("/").pop()}?`,
        message: "You have unsaved changes.",
        confirmLabel: "Discard changes",
        danger: true,
      });
      if (!discard) return;
    }
    docs.delete(path);
    onClose?.(path);
    if (active === path) {
      active = null;
      const next = [...docs.keys()].pop();
      if (next) activate(next);
      else {
        ta.value = "";
        pre.innerHTML = "";
        gutter.innerHTML = "";
        info.textContent = "";
        note.hidden = true;
      }
    }
    paintTabs();
  }

  function rename(from, to) {
    if (!docs.has(from)) return;
    const d = docs.get(from);
    const entries = [...docs.entries()].map(([k, v]) => (k === from ? [to, v] : [k, v]));
    docs.clear();
    for (const [k, v] of entries) docs.set(k, v);
    if (active === from) active = to;
    paintTabs();
  }

  function removed(path) {
    for (const k of [...docs.keys()]) if (k === path || k.startsWith(`${path}/`)) closeDoc(k, true);
  }

  ta.addEventListener("input", () => {
    const d = docs.get(active);
    if (!d) return;
    d.content = ta.value;
    paintBody();
    syncScroll();
  });
  ta.addEventListener("scroll", syncScroll);
  ta.addEventListener("keydown", (e) => {
    const d = docs.get(active);
    if (!d) return;
    const mod = e.ctrlKey || e.metaKey;
    const unit = d.language === "python" ? "    " : "  ";
    if (mod && e.key.toLowerCase() === "s") {
      e.preventDefault();
      save();
      return;
    }
    if (mod && e.key === "Enter") {
      e.preventDefault();
      save().then((ok) => {
        if (ok) onRun?.(active);
      });
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      const { selectionStart: s, selectionEnd: en, value: v } = ta;
      const lineStart = v.lastIndexOf("\n", s - 1) + 1;
      if (s === en && !e.shiftKey) {
        ta.setRangeText(unit, s, en, "end");
      } else {
        const block = v.slice(lineStart, en);
        const changed = e.shiftKey
          ? block.replace(new RegExp(`^( {1,${unit.length}}|\\t)`, "gm"), "")
          : block.replace(/^/gm, unit);
        ta.setRangeText(changed, lineStart, en, "select");
        ta.setSelectionRange(lineStart, lineStart + changed.length);
      }
      ta.dispatchEvent(new Event("input"));
    } else if (e.key === "Enter" && !mod && !e.shiftKey) {
      const { selectionStart: s, value: v } = ta;
      const line = v.slice(v.lastIndexOf("\n", s - 1) + 1, s);
      let indent = /^[ \t]*/.exec(line)[0];
      if (/[:{(\[]\s*$/.test(line)) indent += unit;
      e.preventDefault();
      ta.setRangeText(`\n${indent}`, s, ta.selectionEnd, "end");
      ta.dispatchEvent(new Event("input"));
    } else if (["(", "[", "{", '"', "'"].includes(e.key) && ta.selectionStart !== ta.selectionEnd) {
      e.preventDefault();
      const close = { "(": ")", "[": "]", "{": "}", '"': '"', "'": "'" }[e.key];
      const { selectionStart: s, selectionEnd: en, value: v } = ta;
      ta.setRangeText(e.key + v.slice(s, en) + close, s, en, "select");
      ta.dispatchEvent(new Event("input"));
    }
  });
  window.addEventListener("beforeunload", (e) => {
    if ([...docs.values()].some(dirty)) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  paintTabs();
  return {
    el: root,
    open,
    save,
    saveAll: async () => {
      for (const p of docs.keys()) await save(p);
    },
    reload,
    close: closeDoc,
    rename,
    removed,
    goTo,
    get active() {
      return active;
    },
    paths: () => [...docs.keys()],
    hasUnsaved: () => [...docs.values()].some(dirty),
    focus: () => ta.focus(),
  };
}
