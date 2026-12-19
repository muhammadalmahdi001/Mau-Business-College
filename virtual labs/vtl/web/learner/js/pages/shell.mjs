// Terminal workbench: real shells in tabs, file explorer, code editor, package manager, resources, templates and (for staff) the trainer view.
// Sessions live on the server, so reloading the page or switching device reattaches to the same running terminals.
import { h, clear } from "../lib/dom.mjs";
import { load, save } from "../lib/storage.mjs";
import * as toast from "../lib/toast.mjs";
import { confirmDialog, promptDialog } from "../lib/modal.mjs";
import { pageHead } from "../components/ui.mjs";
import { term, upload, shortPath } from "../shell/client.mjs";
import { TermView, THEMES, DEFAULT_PREFS, loadXterm } from "../shell/term-view.mjs";
import { createExplorer, shellQuote } from "../shell/explorer.mjs";
import { createEditor } from "../shell/editor.mjs";
import { createPackagesPanel } from "../shell/packages-panel.mjs";
import { createPreviewPanel } from "../shell/preview-panel.mjs";
import {
  createResourcesPanel,
  createTemplatesPanel,
  createTrainerPanel,
} from "../shell/side-panels.mjs";

export const title = "Terminal";

let cleanup = [];
export function dispose() {
  for (const f of cleanup) {
    try {
      f();
    } catch {
      /* ignore */
    }
  }
  cleanup = [];
}

const PROFILES = [
  ["bash", "Shell (bash)"],
  ["python", "Python"],
  ["node", "Node.js"],
];
const home = (p) => (p || "").replace(/^\/(mnt|home\/learner)(\/|$)/, "").replace(/^\/+/, "");

export async function render() {
  dispose();
  let prefs = { ...DEFAULT_PREFS, ...load("shell.prefs", {}) };
  const layout = {
    side: load("shell.side", 300),
    edit: load("shell.edit", 0.45),
    sideOpen: load("shell.sideOpen", true),
    panel: load("shell.panel", "files"),
  };
  const tabsState = []; // { id, info, view, host, tabEl, busy }
  let activeId = null;
  let me = null;

  const root = h("div", { class: "page wide shell-root" });
  const statusLine = h("div", { class: "sh-status", "aria-live": "polite" });

  // ---------- load / failure ----------
  try {
    me = await term.me();
  } catch (e) {
    root.append(
      pageHead({
        title: "Terminal",
        sub: "A real shell with your own files, packages and Python.",
      }),
      h(
        "div",
        { class: "sh-fail" },
        h("h3", null, "The terminal service is not reachable"),
        h("p", null, e.message),
        h(
          "p",
          { class: "muted" },
          "Your administrator needs to start it (see docs/TERMINAL.md). The command-style Lab terminal still works.",
        ),
        h(
          "div",
          { class: "row" },
          h(
            "button",
            { class: "btn primary", type: "button", onClick: () => window.location.reload() },
            "Try again",
          ),
          h("a", { class: "btn", href: "#/terminal/labs" }, "Open the Lab terminal"),
        ),
      ),
    );
    return root;
  }
  const staff = ["trainer", "admin"].includes(me.user.role);

  // ---------- components ----------
  const explorer = createExplorer({
    // The file is read from the server first; only once it is in the editor is there a document to show a pane for.
    onOpenFile: async (p, line) => {
      await editor.open(p, line);
      showEditor(true);
      editor.focus();
    },
    onTerminalHere: (dir, cmd) => terminalHere(dir, cmd),
    onChanged: (ev) => {
      if (ev.type === "move") editor.rename(ev.from, ev.to);
      if (ev.type === "delete") editor.removed(ev.path);
    },
  });
  const editor = createEditor({
    onRun: (p) => runFile(p),
    onClose: () => applyLayout(),
    onActive: () => applyLayout(),
  });
  const preview = createPreviewPanel({
    yourPort: me.preview?.yourPort,
    onOpenChange: () => {
      applyLayout();
      paintPreviewBtn();
    },
    onPorts: () => paintPreviewBtn(),
  });
  const packages = createPackagesPanel({ onInstalled: () => explorer.refresh() });
  const resources = createResourcesPanel({ onReset: () => explorer.refresh() });
  const templates = createTemplatesPanel({
    onApplied: (r) => {
      explorer.refresh();
      explorer.reveal(r.path);
      setPanel("files");
    },
  });
  const trainer = staff ? createTrainerPanel() : null;
  cleanup.push(() => {
    resources.dispose?.();
    trainer?.dispose?.();
    packages.dispose?.();
    preview.dispose?.();
  });

  // ---------- layout ----------
  const panels = [
    ["files", "Files", explorer.el],
    ["packages", "Packages", packages.el],
    ["templates", "Templates", templates.el],
    ["usage", "Usage", resources.el],
  ];
  if (trainer) panels.push(["trainer", "Learners", trainer.el]);
  const sideTabs = h("div", { class: "sh-sidetabs", role: "tablist" });
  const sideBody = h("div", { class: "sh-sidebody" });
  const side = h(
    "aside",
    { class: "sh-side", "aria-label": "Workspace tools" },
    sideTabs,
    sideBody,
  );
  const sideResizer = h("div", {
    class: "sh-resizer v",
    role: "separator",
    "aria-orientation": "vertical",
    "aria-label": "Resize side panel",
    tabindex: 0,
  });

  const termTabs = h("div", { class: "sh-tabs", role: "tablist", "aria-label": "Terminals" });
  const newMenu = h("div", { class: "sh-newmenu", hidden: true, role: "menu" });
  const newBtn = h(
    "button",
    {
      class: "btn sm",
      type: "button",
      title: "New terminal",
      "aria-label": "New terminal",
      onClick: () => newTab("bash"),
    },
    "＋",
  );
  const newCaret = h(
    "button",
    {
      class: "btn sm",
      type: "button",
      title: "Choose type",
      "aria-label": "Choose terminal type",
      "aria-haspopup": "menu",
      onClick: (e) => {
        e.stopPropagation();
        newMenu.hidden = !newMenu.hidden;
      },
    },
    "▾",
  );
  for (const [id, label] of PROFILES)
    newMenu.append(
      h(
        "button",
        {
          class: "xp-menu-item",
          type: "button",
          role: "menuitem",
          onClick: () => {
            newMenu.hidden = true;
            newTab(id);
          },
        },
        label,
      ),
    );
  const closeMenu = () => {
    newMenu.hidden = true;
  };
  document.addEventListener("click", closeMenu);
  cleanup.push(() => document.removeEventListener("click", closeMenu));

  const themeSel = h(
    "select",
    {
      class: "pk-select",
      "aria-label": "Terminal colours",
      onChange: (e) => {
        prefs.theme = e.target.value;
        applyPrefs();
      },
    },
    Object.entries(THEMES).map(([k, t]) =>
      h("option", { value: k, selected: k === prefs.theme }, t.name),
    ),
  );
  const previewBtn = h(
    "button",
    {
      class: "btn sm ghost sh-pvbtn",
      type: "button",
      title: "Open your running web app in the browser",
      "aria-label": "Preview your app",
      onClick: () => preview.toggle(),
    },
    "Preview",
  );
  const tb = (label, title, fn) =>
    h(
      "button",
      { class: "btn sm ghost", type: "button", title, "aria-label": title, onClick: fn },
      label,
    );
  const toolbar = h(
    "div",
    { class: "sh-toolbar" },
    tb("^C", "Interrupt (Ctrl+C)", () => active()?.view.interrupt()),
    tb("Clear", "Clear screen", () => active()?.view.clear()),
    tb("A−", "Smaller text", () => active()?.view.setFont(prefs.fontSize - 1)),
    tb("A＋", "Larger text", () => active()?.view.setFont(prefs.fontSize + 1)),
    themeSel,
    tb("Find", "Search in terminal (Ctrl+F)", () => openFind()),
    tb("Copy all", "Copy everything on screen", () => {
      const t = active()?.view.text();
      if (t)
        navigator.clipboard?.writeText(t).then(() => toast.ok("Copied", "Terminal text copied"));
    }),
    previewBtn,
    tb("⤢", "Full screen", () => toggleFull()),
    tb("☰", "Show or hide the side panel", () => {
      layout.sideOpen = !layout.sideOpen;
      save("shell.sideOpen", layout.sideOpen);
      applyLayout();
    }),
  );
  const assistBtn = h(
    "button",
    {
      class: "btn sm ghost",
      type: "button",
      title: "Let a trainer type in this terminal",
      onClick: toggleAssist,
      hidden: true,
    },
    "Allow trainer help",
  );
  toolbar.insertBefore(assistBtn, themeSel);

  const hosts = h("div", { class: "sh-hosts" });
  const findBar = h(
    "div",
    { class: "sh-find", hidden: true },
    h("input", {
      type: "search",
      class: "pk-input",
      placeholder: "Find in terminal",
      "aria-label": "Find in terminal",
      onInput: (e) => active()?.view.findNext(e.target.value, { incremental: true }),
      onKeydown: (e) => {
        if (e.key === "Enter")
          e.shiftKey
            ? active()?.view.findPrev(e.target.value)
            : active()?.view.findNext(e.target.value);
        if (e.key === "Escape") closeFind();
      },
    }),
    tb("↑", "Previous match", () => active()?.view.findPrev(findBar.querySelector("input").value)),
    tb("↓", "Next match", () => active()?.view.findNext(findBar.querySelector("input").value)),
    tb("✕", "Close search", closeFind),
  );
  const termPane = h(
    "section",
    { class: "sh-termpane", "aria-label": "Terminal" },
    h(
      "div",
      { class: "sh-tabrow" },
      termTabs,
      h("div", { class: "sh-newwrap" }, newBtn, newCaret, newMenu),
    ),
    toolbar,
    findBar,
    hosts,
    statusLine,
  );
  const editResizer = h("div", {
    class: "sh-resizer h",
    role: "separator",
    "aria-orientation": "horizontal",
    "aria-label": "Resize editor",
    tabindex: 0,
  });
  const top = h("div", { class: "sh-top" }, editor.el, preview.el);
  const main = h("div", { class: "sh-main" }, top, editResizer, termPane);
  const bench = h("div", { class: "sh-bench" }, side, sideResizer, main);

  const lab = h("a", { class: "btn sm", href: "#/terminal/labs" }, "Lab commands");
  const sandboxChip = h(
    "span",
    { class: ["chip", me.sandbox.profile === "userns" ? "on" : "warn"], title: me.sandbox.reason },
    me.sandbox.profile === "userns" ? "Isolated sandbox" : "Weak sandbox",
  );
  root.append(
    pageHead({
      title: "Terminal",
      sub: "A real shell with your own files, Python and Node. Install packages, run code, and keep working after a reload.",
      actions: [sandboxChip, lab],
    }),
    bench,
  );

  // ---------- panels ----------
  function setPanel(id) {
    layout.panel = id;
    save("shell.panel", id);
    clear(sideTabs);
    for (const [pid, label] of panels)
      sideTabs.append(
        h(
          "button",
          {
            class: ["sh-sidetab", pid === id && "on"],
            type: "button",
            role: "tab",
            "aria-selected": String(pid === id),
            onClick: () => setPanel(pid),
          },
          label,
        ),
      );
    clear(sideBody);
    sideBody.append(panels.find((p) => p[0] === id)?.[2] || panels[0][2]);
    if (id === "usage") resources.refresh();
    if (id === "packages") packages.refresh({ fresh: true });
    if (id === "files") explorer.refresh();
    if (id === "trainer") trainer?.refresh();
  }

  function applyLayout() {
    bench.style.setProperty("--side-w", layout.sideOpen ? `${layout.side}px` : "0px");
    bench.classList.toggle("side-closed", !layout.sideOpen);
    const hasDocs = editor.paths().length > 0;
    const hasPreview = preview.isOpen();
    const hasTop = hasDocs || hasPreview;
    main.style.setProperty("--edit-h", hasTop ? `${Math.round(layout.edit * 100)}%` : "0%");
    main.classList.toggle("has-editor", hasTop);
    top.classList.toggle("only-preview", hasPreview && !hasDocs);
    top.classList.toggle("only-editor", hasDocs && !hasPreview);
    editor.el.hidden = !hasDocs;
    setTimeout(() => active()?.view.refit(), 50);
  }
  function paintPreviewBtn() {
    const n = preview.ports().length;
    previewBtn.classList.toggle("on", preview.isOpen());
    previewBtn.textContent = n ? `Preview · ${n}` : "Preview";
    previewBtn.title = n
      ? `${n} app${n === 1 ? " is" : "s are"} running. Open in the browser.`
      : "Open your running web app in the browser";
  }
  function showEditor(on) {
    if (on && layout.edit < 0.2) layout.edit = 0.45;
    applyLayout();
  }

  function drag(el, onMove, onEnd) {
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      const mv = (ev) => onMove(ev);
      const up = () => {
        el.removeEventListener("pointermove", mv);
        el.removeEventListener("pointerup", up);
        onEnd?.();
      };
      el.addEventListener("pointermove", mv);
      el.addEventListener("pointerup", up);
    });
  }
  drag(
    sideResizer,
    (ev) => {
      const r = bench.getBoundingClientRect();
      layout.side = Math.max(200, Math.min(560, ev.clientX - r.left));
      applyLayout();
    },
    () => save("shell.side", layout.side),
  );
  drag(
    editResizer,
    (ev) => {
      const r = main.getBoundingClientRect();
      layout.edit = Math.max(0.15, Math.min(0.8, (ev.clientY - r.top) / r.height));
      applyLayout();
    },
    () => save("shell.edit", layout.edit),
  );
  for (const [el, axis] of [
    [sideResizer, "side"],
    [editResizer, "edit"],
  ]) {
    el.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 40 : 15;
      if (axis === "side" && ["ArrowLeft", "ArrowRight"].includes(e.key)) {
        layout.side = Math.max(
          200,
          Math.min(560, layout.side + (e.key === "ArrowRight" ? step : -step)),
        );
        applyLayout();
        save("shell.side", layout.side);
      }
      if (axis === "edit" && ["ArrowUp", "ArrowDown"].includes(e.key)) {
        layout.edit = Math.max(
          0.15,
          Math.min(0.8, layout.edit + (e.key === "ArrowDown" ? 0.03 : -0.03)),
        );
        applyLayout();
        save("shell.edit", layout.edit);
      }
    });
  }

  // A command in a terminal just finished: it may have installed packages or created files, so the open side panel catches up.
  let afterTimer = null;
  function afterCommand() {
    clearTimeout(afterTimer);
    afterTimer = setTimeout(() => {
      if (layout.panel === "packages") packages.refresh({ fresh: true });
      if (layout.panel === "files") explorer.refresh();
      preview.refresh();
    }, 700);
  }
  cleanup.push(() => clearTimeout(afterTimer));

  // ---------- terminals ----------
  const active = () => tabsState.find((t) => t.id === activeId);

  function paintTabs() {
    clear(termTabs);
    tabsState.forEach((t, i) => {
      const st = t.view?.state || "connecting";
      termTabs.append(
        h(
          "div",
          {
            class: ["sh-tab", t.id === activeId && "on", st],
            role: "tab",
            "aria-selected": String(t.id === activeId),
            tabindex: t.id === activeId ? 0 : -1,
            title: `${t.info.name} (${t.info.profile}) · Alt+${i + 1}`,
            onClick: () => select(t.id),
            onDblclick: () => rename(t),
            onKeydown: (e) => {
              if (e.key === "Enter" || e.key === " ") select(t.id);
            },
          },
          h("span", { class: ["sh-dot", st, t.busy && "busy"], "aria-hidden": "true" }),
          h("span", { class: "sh-tab-name" }, t.info.name),
          t.busy ? h("span", { class: "sh-tab-fg" }, t.busy) : null,
          h(
            "button",
            {
              class: "ed-x",
              type: "button",
              "aria-label": `Close ${t.info.name}`,
              onClick: (e) => {
                e.stopPropagation();
                closeTab(t);
              },
            },
            "×",
          ),
        ),
      );
    });
  }

  async function addView(info, { mode = "rw", select: sel = true } = {}) {
    const host = h("div", { class: "sh-host", hidden: true });
    hosts.append(host);
    const entry = { id: info.id, info, host, busy: "", view: null };
    entry.view = new TermView({
      host,
      sessionId: info.id,
      mode,
      prefs,
      handlers: {
        onState: () => {
          paintTabs();
          paintStatus();
        },
        onForeground: (fg) => {
          entry.busy =
            fg &&
            !["bash", "sh", "python", "python3", "node", "unshare", "setpriv"].includes(fg.name)
              ? fg.name
              : "";
          paintTabs();
          paintStatus();
        },
        onPrompt: ({ exit, cwd }) => {
          entry.cwd = cwd;
          entry.exit = exit;
          paintStatus();
          afterCommand();
        },
        onReady: (m) => {
          entry.assist = m.assist;
          if (m.name) entry.info.name = m.name;
          paintTabs();
          paintStatus();
        },
        onPeers: (peers, assist) => {
          entry.peers = peers;
          entry.assist = assist;
          paintStatus();
        },
        onOpenFile: (p) => openFromTerminal(entry, p),
        onPreview: (port) => {
          if (Number.isInteger(port) && port > 1023) preview.open(port);
        },
        onDropFiles: (files, cwd) => dropUpload(files, cwd),
        onPrefs: (p) => {
          prefs = { ...prefs, fontSize: p.fontSize, theme: p.theme };
          save("shell.prefs", prefs);
          themeSel.value = prefs.theme;
          for (const t of tabsState)
            if (t !== entry) {
              t.view.term.options.fontSize = prefs.fontSize;
              t.view.term.options.theme = THEMES[prefs.theme];
            }
        },
        onSearch: openFind,
        onLatency: () => paintStatus(),
        onWarn: (m) => toast.warn("Terminal", m),
        onExit: (info2) => {
          paintTabs();
          paintStatus();
          if (info2?.gone)
            toast.warn("Terminal closed", `${entry.info.name} is no longer running.`);
        },
      },
    });
    tabsState.push(entry);
    await entry.view.mount();
    if (sel) select(info.id);
    paintTabs();
    return entry;
  }

  function select(id) {
    activeId = id;
    save("shell.active", id);
    for (const t of tabsState) t.host.hidden = t.id !== id;
    const t = active();
    if (t) {
      setTimeout(() => {
        t.view.refit(true);
        t.view.focus();
      }, 30);
    }
    assistBtn.hidden = !t || t.view.mode === "watch";
    paintTabs();
    paintStatus();
  }

  async function newTab(profile = "bash", { cwd, name } = {}) {
    try {
      statusLine.textContent = "Opening a terminal…";
      const size = hosts.clientWidth
        ? {
            cols: Math.max(40, Math.floor(hosts.clientWidth / 8.4)),
            rows: Math.max(10, Math.floor(hosts.clientHeight / 18)),
          }
        : {};
      const info = await term.create({ profile, cwd, name, ...size });
      await loadXterm();
      const e = await addView(info);
      return e;
    } catch (e) {
      toast.fail("Cannot open a terminal", e.message);
      statusLine.textContent = "";
      return null;
    }
  }

  async function closeTab(t) {
    if (t.busy) {
      const ok = await confirmDialog({
        title: `Close ${t.info.name}?`,
        message: `“${t.busy}” is still running and will be stopped.`,
        confirmLabel: "Close terminal",
        danger: true,
      });
      if (!ok) return;
    }
    try {
      await term.close(t.id);
    } catch (e) {
      if (e.status !== 404) {
        toast.fail("Close", e.message);
        return;
      }
    }
    t.view.dispose();
    t.host.remove();
    tabsState.splice(tabsState.indexOf(t), 1);
    if (activeId === t.id) {
      activeId = null;
      const next = tabsState[tabsState.length - 1];
      if (next) select(next.id);
    }
    paintTabs();
    paintStatus();
    if (!tabsState.length) statusLine.textContent = "No terminal open. Press ＋ to start one.";
  }

  async function rename(t) {
    const name = await promptDialog({
      title: "Rename terminal",
      label: "Name",
      value: t.info.name,
      validate: (v) => (v ? null : "Give it a name"),
    });
    if (!name) return;
    try {
      await term.rename(t.id, name);
      t.info.name = name;
      paintTabs();
    } catch (e) {
      toast.fail("Rename", e.message);
    }
  }

  async function toggleAssist() {
    const t = active();
    if (!t) return;
    const on = !t.assist;
    t.view.setAssist(on);
    t.assist = on;
    toast.info(
      on ? "Trainer help is on" : "Trainer help is off",
      on
        ? "A trainer who is watching can now type. Switch it off any time."
        : "Trainers can only watch.",
    );
    paintStatus();
  }

  function paintStatus() {
    const t = active();
    assistBtn.textContent = t?.assist ? "Stop trainer help" : "Allow trainer help";
    assistBtn.classList.toggle("on", !!t?.assist);
    if (!t) return;
    const st = t.view.state;
    const parts = [];
    parts.push(
      h(
        "span",
        { class: ["sh-pill", st] },
        st === "live"
          ? "connected"
          : st === "reconnecting"
            ? "reconnecting…"
            : st === "ended"
              ? "ended"
              : "connecting…",
      ),
    );
    if (t.cwd || t.view.cwd)
      parts.push(
        h("span", { class: "mono", title: "Working folder" }, shortPath(t.cwd || t.view.cwd)),
      );
    if (t.exit !== undefined && t.exit !== null)
      parts.push(
        h(
          "span",
          {
            class: ["sh-exit", t.exit === 0 ? "ok" : "bad"],
            title: "Exit status of the last command",
          },
          t.exit === 0 ? "✓ ok" : `✗ exit ${t.exit}`,
        ),
      );
    if (t.busy) parts.push(h("span", { class: "sh-busy" }, `running ${t.busy}`));
    if (t.peers?.some((p) => p.user !== me.user.id))
      parts.push(
        h(
          "span",
          { class: "sh-peer" },
          `${t.peers
            .filter((p) => p.user !== me.user.id)
            .map((p) => p.name || p.user)
            .join(", ")} ${t.peers.some((p) => p.mode === "assist") ? "helping" : "watching"}`,
        ),
      );
    if (t.view.latency !== null && t.view.latency !== undefined)
      parts.push(h("span", { class: "muted" }, `${t.view.latency} ms`));
    parts.push(
      h("span", { class: "muted" }, `${t.view.term?.cols || "–"}×${t.view.term?.rows || "–"}`),
    );
    clear(statusLine);
    statusLine.append(...parts);
  }

  // ---------- cross-component actions ----------
  async function terminalHere(dir, cmd) {
    const t = active();
    const live = t && t.view.state === "live" && !t.busy && t.view.mode !== "watch";
    if (live) {
      t.view.type(`cd ${dir ? `"$HOME"/${shellQuote(dir)}` : '"$HOME"'}\r`);
      if (cmd) t.view.type(`${cmd}\r`);
      t.view.focus();
      return;
    }
    const e = await newTab("bash", { cwd: dir });
    if (e && cmd) setTimeout(() => e.view.type(`${cmd}\r`), 900);
  }

  async function runFile(path) {
    const dir = path.split("/").slice(0, -1).join("/");
    const file = path.split("/").pop();
    const ext = file.split(".").pop().toLowerCase();
    const cmd =
      ext === "py"
        ? `python ${shellQuote(file)}`
        : ["js", "mjs", "cjs"].includes(ext)
          ? `node ${shellQuote(file)}`
          : ext === "sh"
            ? `bash ${shellQuote(file)}`
            : `./${shellQuote(file)}`;
    await terminalHere(dir, cmd);
  }

  async function openFromTerminal(entry, p) {
    // `vtl edit` sends a path relative to the home folder; an absolute path inside the sandbox starts with the home mount.
    const rel = p.startsWith("/") ? home(p) : p.replace(/^\.?\//, "");
    editor.open(rel);
    showEditor(true);
  }

  async function dropUpload(files, cwd) {
    const dir = home(cwd || "") || "projects";
    let n = 0;
    for (const f of files) {
      try {
        await upload(dir, f);
        n++;
      } catch (e) {
        toast.fail(`Upload ${f.name}`, e.message);
      }
    }
    if (n) {
      toast.ok("Uploaded", `${n} file${n === 1 ? "" : "s"} in ~/${dir}`);
      explorer.refresh(dir);
    }
  }

  function openFind() {
    findBar.hidden = false;
    const i = findBar.querySelector("input");
    i.focus();
    i.select();
  }
  function closeFind() {
    findBar.hidden = true;
    active()?.view.clearSearch();
    active()?.view.focus();
  }
  function toggleFull() {
    root.classList.toggle("full");
    setTimeout(() => active()?.view.refit(true), 80);
  }

  function applyPrefs() {
    save("shell.prefs", prefs);
    for (const t of tabsState) {
      t.view.prefs = { ...t.view.prefs, ...prefs };
      t.view.setTheme(prefs.theme);
    }
  }

  const keys = (e) => {
    if (!root.isConnected) return;
    if (e.altKey && /^[1-9]$/.test(e.key) && tabsState[Number(e.key) - 1]) {
      e.preventDefault();
      select(tabsState[Number(e.key) - 1].id);
    } else if (e.ctrlKey && e.shiftKey && e.code === "Backquote") {
      e.preventDefault();
      newTab("bash");
    } else if (e.ctrlKey && !e.shiftKey && e.code === "Backquote") {
      e.preventDefault();
      active()?.view.focus();
    } else if (
      e.ctrlKey &&
      !e.shiftKey &&
      e.key.toLowerCase() === "b" &&
      document.activeElement?.closest?.(".sh-side, .sh-hosts") === null
    ) {
      e.preventDefault();
      layout.sideOpen = !layout.sideOpen;
      save("shell.sideOpen", layout.sideOpen);
      applyLayout();
    }
  };
  document.addEventListener("keydown", keys);
  cleanup.push(() => document.removeEventListener("keydown", keys));

  window.addEventListener("resize", () => active()?.view.refit());
  cleanup.push(() => {
    for (const t of tabsState) t.view.dispose();
    tabsState.length = 0;
  });

  // ---------- start ----------
  setPanel(panels.some((p) => p[0] === layout.panel) ? layout.panel : "files");
  applyLayout();
  const alive = me.sessions.filter((s) => s.state !== "exited" && s.owner.id === me.user.id);
  setTimeout(async () => {
    if (!root.isConnected) return;
    if (alive.length) {
      const want = load("shell.active", null);
      for (const s of alive) await addView(s, { select: false });
      select(alive.find((s) => s.id === want)?.id || alive[0].id);
    } else await newTab("bash");
  }, 0);

  return root;
}
