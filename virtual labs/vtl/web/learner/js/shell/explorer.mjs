// File explorer: lazy tree of the learner's workspace with context menu, drag and drop (move inside, upload from outside),
// keyboard navigation, rename/delete/copy, search, and download. Talks only to the terminal service file API.
import { h, clear } from "../lib/dom.mjs";
import { confirmDialog, promptDialog } from "../lib/modal.mjs";
import * as toast from "../lib/toast.mjs";
import { bytes } from "../lib/format.mjs";
import { download, term, upload } from "./client.mjs";

const ICONS = { dir: "▸", dirOpen: "▾", file: "·" };
const EXT_BADGE = {
  py: "PY",
  js: "JS",
  mjs: "JS",
  ts: "TS",
  json: "{}",
  md: "MD",
  csv: "CSV",
  html: "<>",
  css: "#",
  sh: "$",
  txt: "TXT",
  ipynb: "NB",
  yml: "YML",
  yaml: "YML",
  sql: "SQL",
};
const badge = (name) => EXT_BADGE[name.split(".").pop().toLowerCase()] || "";

const join = (a, b) => (a ? `${a}/${b}` : b);
const parentOf = (p) => p.split("/").slice(0, -1).join("/");
const baseOf = (p) => p.split("/").pop();

export function createExplorer({ onOpenFile, onTerminalHere, onChanged, onSelect } = {}) {
  const state = {
    expanded: new Set(["", "projects"]),
    cache: new Map(),
    selected: null,
    showHidden: false,
    filter: "",
    loading: new Set(),
    dragging: null,
    searchMode: false,
  };

  const tree = h("div", {
    class: "xp-tree",
    role: "tree",
    tabindex: 0,
    "aria-label": "Workspace files",
  });
  const status = h("div", { class: "xp-status", "aria-live": "polite" });
  const search = h("input", {
    class: "xp-search",
    type: "search",
    placeholder: "Find files (Enter to search inside too)",
    "aria-label": "Find files",
  });
  const fileInput = h("input", { type: "file", multiple: true, hidden: true });
  const menu = h("div", { class: "xp-menu", role: "menu", hidden: true });
  const root = h("div", { class: "xp" });

  const btn = (label, title, fn, cls = "") =>
    h(
      "button",
      { class: ["xp-btn", cls], type: "button", title, "aria-label": title, onClick: fn },
      label,
    );
  const toolbar = h(
    "div",
    { class: "xp-toolbar" },
    btn("＋ File", "New file", () => create("file")),
    btn("＋ Folder", "New folder", () => create("dir")),
    btn("⇪", "Upload files", () => fileInput.click()),
    btn("↻", "Refresh", () => refresh()),
    btn("⊟", "Collapse all", () => {
      state.expanded = new Set([""]);
      paint();
    }),
    btn("◌", "Show or hide dotfiles", (e) => {
      state.showHidden = !state.showHidden;
      e.currentTarget.classList.toggle("on", state.showHidden);
      paint();
    }),
  );
  root.append(toolbar, search, tree, status, fileInput, menu);

  const notify = (msg) => {
    status.textContent = msg;
  };
  const fail = (e) => toast.fail("Files", e?.message || String(e));

  async function load(path, { force = false } = {}) {
    if (!force && state.cache.has(path)) return state.cache.get(path);
    if (state.loading.has(path)) return state.cache.get(path) || [];
    state.loading.add(path);
    try {
      const r = await term.list(path);
      state.cache.set(path, r.entries);
      return r.entries;
    } catch (e) {
      state.cache.delete(path);
      if (e.status !== 404) fail(e);
      return [];
    } finally {
      state.loading.delete(path);
    }
  }

  async function refresh(path) {
    if (path !== undefined) state.cache.delete(path);
    else state.cache.clear();
    await paint();
  }

  async function paint() {
    const frag = document.createDocumentFragment();
    const rows = [];
    async function walk(path, depth) {
      const entries = await load(path);
      for (const e of entries) {
        if (!state.showHidden && e.hidden && ![".env", ".gitignore"].includes(e.name)) continue;
        const p = join(path, e.name);
        rows.push({ e, p, depth });
        if (e.type === "dir" && state.expanded.has(p)) await walk(p, depth + 1);
      }
    }
    await walk("", 0);
    for (const { e, p, depth } of rows) frag.append(row(e, p, depth));
    if (!rows.length)
      frag.append(
        h(
          "div",
          { class: "xp-empty" },
          "Your workspace is empty. Create a file, upload one, or start from a template.",
        ),
      );
    clear(tree);
    tree.append(frag);
    notify(`${rows.length} item${rows.length === 1 ? "" : "s"}`);
  }

  function row(e, p, depth) {
    const isDir = e.type === "dir";
    const open = isDir && state.expanded.has(p);
    const el = h(
      "div",
      {
        class: ["xp-row", state.selected === p && "sel", e.heavy && "heavy", e.hidden && "dim"],
        role: "treeitem",
        "aria-level": depth + 1,
        "aria-expanded": isDir ? String(open) : undefined,
        "aria-selected": String(state.selected === p),
        draggable: "true",
        dataset: { path: p, type: e.type },
        style: { paddingLeft: `${8 + depth * 14}px` },
        onClick: (ev) => {
          select(p, e);
          if (isDir) toggle(p);
          else if (!ev.detail || ev.detail === 1) onOpenFile?.(p);
        },
        onContextmenu: (ev) => {
          ev.preventDefault();
          select(p, e);
          showMenu(ev.clientX, ev.clientY, p, e);
        },
      },
      h("span", { class: "xp-caret" }, isDir ? (open ? ICONS.dirOpen : ICONS.dir) : ICONS.file),
      !isDir && badge(e.name) ? h("span", { class: "xp-badge" }, badge(e.name)) : null,
      h("span", { class: "xp-name" }, e.name, e.link ? " ↗" : ""),
      !isDir ? h("span", { class: "xp-size" }, bytes(e.size)) : null,
    );
    el.addEventListener("dragstart", (ev) => {
      state.dragging = p;
      ev.dataTransfer.setData("text/plain", p);
      ev.dataTransfer.effectAllowed = "copyMove";
    });
    el.addEventListener("dragend", () => {
      state.dragging = null;
    });
    if (isDir) {
      el.addEventListener("dragover", (ev) => {
        ev.preventDefault();
        el.classList.add("drop");
      });
      el.addEventListener("dragleave", () => el.classList.remove("drop"));
      el.addEventListener("drop", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        el.classList.remove("drop");
        dropOn(p, ev);
      });
    }
    return el;
  }

  async function dropOn(dir, ev) {
    if (ev.dataTransfer.files?.length) {
      await uploadFiles([...ev.dataTransfer.files], dir);
      return;
    }
    const from = state.dragging || ev.dataTransfer.getData("text/plain");
    if (!from || from === dir || parentOf(from) === dir || dir.startsWith(`${from}/`)) return;
    try {
      await term.move(from, join(dir, baseOf(from)), ev.ctrlKey || ev.altKey);
      state.expanded.add(dir);
      toast.ok(ev.ctrlKey || ev.altKey ? "Copied" : "Moved", `${baseOf(from)} → ${dir || "~"}`);
      await refresh();
      onChanged?.({ type: "move", from, to: join(dir, baseOf(from)) });
    } catch (e) {
      fail(e);
    }
  }

  tree.addEventListener("dragover", (ev) => {
    if (ev.dataTransfer?.types?.includes("Files")) ev.preventDefault();
  });
  tree.addEventListener("drop", (ev) => {
    ev.preventDefault();
    if (ev.dataTransfer.files?.length) uploadFiles([...ev.dataTransfer.files], "projects");
    else if (state.dragging) dropOn("", ev);
  });

  function select(p, e) {
    state.selected = p;
    for (const r of tree.querySelectorAll(".xp-row")) {
      const on = r.dataset.path === p;
      r.classList.toggle("sel", on);
      r.setAttribute("aria-selected", String(on));
    }
    onSelect?.(p, e);
  }

  function toggle(p) {
    if (state.expanded.has(p)) state.expanded.delete(p);
    else state.expanded.add(p);
    paint();
  }

  const targetDir = () => {
    if (!state.selected) return "projects";
    const el = [...tree.querySelectorAll(".xp-row")].find((r) => r.dataset.path === state.selected);
    return el?.dataset.type === "dir" ? state.selected : parentOf(state.selected) || "projects";
  };

  async function create(kind, dir = targetDir()) {
    const name = await promptDialog({
      title: kind === "dir" ? "New folder" : "New file",
      label: `Name (inside ${dir || "~"})`,
      placeholder: kind === "dir" ? "my-folder" : "script.py",
      validate: (v) =>
        !v.trim()
          ? "Give it a name"
          : /[\\\0]/.test(v) || v.includes("..")
            ? "That name is not allowed"
            : null,
      confirmLabel: "Create",
    });
    if (!name) return;
    const path = join(dir, name.trim().replace(/^\/+/, ""));
    try {
      if (kind === "dir") await term.mkdir(path);
      else await term.write(path, "", undefined);
      state.expanded.add(dir);
      await refresh(dir);
      select(path);
      if (kind === "file") onOpenFile?.(path);
      onChanged?.({ type: "create", path });
    } catch (e) {
      fail(e);
    }
  }

  async function rename(p) {
    const name = await promptDialog({
      title: "Rename",
      label: "New name",
      value: baseOf(p),
      confirmLabel: "Rename",
      validate: (v) =>
        !v.trim() || /[/\\\0]/.test(v) ? "Use a simple name without slashes" : null,
    });
    if (!name || name === baseOf(p)) return;
    try {
      await term.move(p, join(parentOf(p), name.trim()));
      await refresh();
      onChanged?.({ type: "move", from: p, to: join(parentOf(p), name.trim()) });
    } catch (e) {
      fail(e);
    }
  }

  async function duplicate(p) {
    const b = baseOf(p);
    const dot = b.lastIndexOf(".");
    const copyName = dot > 0 ? `${b.slice(0, dot)}-copy${b.slice(dot)}` : `${b}-copy`;
    try {
      await term.move(p, join(parentOf(p), copyName), true);
      await refresh();
    } catch (e) {
      fail(e);
    }
  }

  async function remove(p) {
    const ok = await confirmDialog({
      title: `Delete ${baseOf(p)}?`,
      message: "This cannot be undone. Folders are deleted with everything inside.",
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    try {
      await term.remove(p);
      if (state.selected === p) state.selected = null;
      await refresh();
      onChanged?.({ type: "delete", path: p });
    } catch (e) {
      fail(e);
    }
  }

  async function uploadFiles(files, dir) {
    let done = 0;
    for (const f of files) {
      notify(`Uploading ${f.name} (${bytes(f.size)})…`);
      try {
        await upload(dir || "projects", f, {
          onProgress: (x) => notify(`Uploading ${f.name} ${Math.round(x * 100)}%`),
        });
        done++;
      } catch (e) {
        fail(e);
      }
    }
    if (done)
      toast.ok("Uploaded", `${done} file${done === 1 ? "" : "s"} added to ${dir || "projects"}`);
    state.expanded.add(dir || "projects");
    await refresh(dir || "projects");
    onChanged?.({ type: "upload", dir });
  }
  fileInput.addEventListener("change", async () => {
    await uploadFiles([...fileInput.files], targetDir());
    fileInput.value = "";
  });

  function showMenu(x, y, p, e) {
    const isDir = e.type === "dir";
    const items = [
      !isDir && ["Open", () => onOpenFile?.(p)],
      isDir && ["New file here", () => create("file", p)],
      isDir && ["New folder here", () => create("dir", p)],
      isDir && ["Open terminal here", () => onTerminalHere?.(p)],
      !isDir && ["Run in terminal", () => onTerminalHere?.(parentOf(p), runCommandFor(p))],
      ["Rename", () => rename(p)],
      ["Duplicate", () => duplicate(p)],
      [
        "Download" + (isDir ? " (.tar.gz)" : ""),
        () => download(p, isDir ? `${baseOf(p)}.tar.gz` : baseOf(p)).catch(fail),
      ],
      !isDir && [
        e.exec ? "Remove execute permission" : "Make executable",
        async () => {
          await term.exec(p, !e.exec).catch(fail);
          refresh(parentOf(p));
        },
      ],
      [
        "Copy path",
        () => navigator.clipboard?.writeText(`~/${p}`).then(() => toast.ok("Copied", `~/${p}`)),
      ],
      ["Delete", () => remove(p), "danger"],
    ].filter(Boolean);
    clear(menu);
    for (const [label, fn, cls] of items) {
      menu.append(
        h(
          "button",
          {
            class: ["xp-menu-item", cls],
            type: "button",
            role: "menuitem",
            onClick: () => {
              hideMenu();
              fn();
            },
          },
          label,
        ),
      );
    }
    menu.hidden = false;
    const r = root.getBoundingClientRect();
    menu.style.left = `${Math.min(x - r.left, r.width - 190)}px`;
    menu.style.top = `${Math.min(y - r.top, r.height - items.length * 30 - 10)}px`;
    menu.firstElementChild?.focus();
  }
  const hideMenu = () => {
    menu.hidden = true;
  };
  document.addEventListener("click", hideMenu);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") hideMenu();
  });

  function runCommandFor(p) {
    const b = baseOf(p);
    const ext = b.split(".").pop().toLowerCase();
    if (ext === "py") return `python ${shellQuote(b)}`;
    if (ext === "js" || ext === "mjs" || ext === "cjs") return `node ${shellQuote(b)}`;
    if (ext === "sh") return `bash ${shellQuote(b)}`;
    return `./${shellQuote(b)}`;
  }

  tree.addEventListener("keydown", (ev) => {
    const rows = [...tree.querySelectorAll(".xp-row")];
    if (!rows.length) return;
    let i = rows.findIndex((r) => r.dataset.path === state.selected);
    const cur = rows[i];
    const go = (n) => {
      const r = rows[Math.max(0, Math.min(rows.length - 1, n))];
      r.scrollIntoView({ block: "nearest" });
      select(r.dataset.path, { type: r.dataset.type });
    };
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      go(i + 1);
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      go(i < 0 ? 0 : i - 1);
    } else if (ev.key === "ArrowRight" && cur?.dataset.type === "dir") {
      ev.preventDefault();
      if (!state.expanded.has(cur.dataset.path)) toggle(cur.dataset.path);
      else go(i + 1);
    } else if (ev.key === "ArrowLeft" && cur) {
      ev.preventDefault();
      if (cur.dataset.type === "dir" && state.expanded.has(cur.dataset.path))
        toggle(cur.dataset.path);
      else {
        const par = parentOf(cur.dataset.path);
        i = rows.findIndex((r) => r.dataset.path === par);
        if (i >= 0) go(i);
      }
    } else if (ev.key === "Enter" && cur) {
      ev.preventDefault();
      if (cur.dataset.type === "dir") toggle(cur.dataset.path);
      else onOpenFile?.(cur.dataset.path);
    } else if (ev.key === "F2" && cur) {
      ev.preventDefault();
      rename(cur.dataset.path);
    } else if (ev.key === "Delete" && cur) {
      ev.preventDefault();
      remove(cur.dataset.path);
    }
  });

  let searchTimer;
  search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    const v = search.value.trim();
    if (v.length < 2) {
      state.searchMode = false;
      paint();
      return;
    }
    searchTimer = setTimeout(() => runSearch(v, false), 250);
  });
  search.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && search.value.trim().length >= 2) runSearch(search.value.trim(), true);
    if (ev.key === "Escape") {
      search.value = "";
      state.searchMode = false;
      paint();
    }
  });

  async function runSearch(text, content) {
    try {
      notify("Searching…");
      const r = await term.search(text, content);
      state.searchMode = true;
      clear(tree);
      if (!r.hits.length)
        tree.append(h("div", { class: "xp-empty" }, `Nothing found for “${text}”.`));
      for (const hit of r.hits) {
        tree.append(
          h(
            "div",
            {
              class: "xp-row hit",
              role: "treeitem",
              tabindex: -1,
              onClick: () => {
                if (hit.type === "file") onOpenFile?.(hit.path, hit.line);
                else {
                  state.expanded.add(hit.path);
                  search.value = "";
                  paint();
                }
              },
            },
            h("span", { class: "xp-name" }, hit.path),
            hit.line ? h("span", { class: "xp-size" }, `line ${hit.line}`) : null,
            hit.preview ? h("div", { class: "xp-preview" }, hit.preview) : null,
          ),
        );
      }
      notify(
        `${r.hits.length}${r.truncated ? "+" : ""} match${r.hits.length === 1 ? "" : "es"}${content ? "" : " by name. Press Enter to search inside files"}`,
      );
    } catch (e) {
      fail(e);
    }
  }

  paint();
  return {
    el: root,
    refresh,
    uploadFiles,
    create,
    select: (p) => select(p, {}),
    selected: () => state.selected,
    targetDir,
    reveal: async (p) => {
      let acc = "";
      for (const part of parentOf(p).split("/").filter(Boolean)) {
        acc = join(acc, part);
        state.expanded.add(acc);
      }
      await paint();
      select(p, {});
    },
  };
}

export const shellQuote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);
