// Packages panel: what is installed (pip venv, npm per project, npm global), install/uninstall with a live log,
// a look-up that checks the name exists before installing, and one-click environment sets (data science, ML, web…).
import { h, clear } from "../lib/dom.mjs";
import * as toast from "../lib/toast.mjs";
import { confirmDialog } from "../lib/modal.mjs";
import { term, streamJob } from "./client.mjs";

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "");

export function createPackagesPanel({ onInstalled, openTerminalWith } = {}) {
  const st = {
    manager: "pip",
    cwd: "projects/scratch",
    global: false,
    installed: null,
    projects: [],
    envs: [],
    job: null,
    abort: null,
    lookup: null,
    busy: false,
  };

  const root = h("div", { class: "pk" });
  const seg = h("div", { class: "pk-seg", role: "tablist" });
  const projectRow = h("div", { class: "pk-row" });
  const input = h("input", {
    class: "pk-input",
    type: "text",
    placeholder: "package name, e.g. pandas or express@4",
    "aria-label": "Package to install",
    autocomplete: "off",
    spellcheck: "false",
  });
  const lookupBox = h("div", { class: "pk-lookup", "aria-live": "polite" });
  const installBtn = h(
    "button",
    { class: "btn primary", type: "button", onClick: () => install([input.value.trim()]) },
    "Install",
  );
  const list = h("div", { class: "pk-list" });
  const envBox = h("div", { class: "pk-envs" });
  const logBox = h("pre", { class: "pk-log", hidden: true, "aria-live": "polite" });
  const logHead = h("div", { class: "pk-loghead", hidden: true });
  root.append(
    seg,
    projectRow,
    h("div", { class: "pk-add" }, input, installBtn),
    lookupBox,
    logHead,
    logBox,
    h(
      "h4",
      { class: "pk-h" },
      "Installed ",
      h(
        "button",
        {
          class: "xp-btn",
          type: "button",
          title: "Refresh the list",
          "aria-label": "Refresh installed packages",
          onClick: () => refresh({ fresh: true }),
        },
        "⟳",
      ),
    ),
    list,
    h("h4", { class: "pk-h" }, "Ready-made sets"),
    envBox,
  );

  function paintSeg() {
    clear(seg);
    for (const [id, label] of [
      ["pip", "Python (pip)"],
      ["npm", "Node (npm)"],
    ]) {
      seg.append(
        h(
          "button",
          {
            class: ["pk-tab", st.manager === id && "on"],
            type: "button",
            role: "tab",
            "aria-selected": String(st.manager === id),
            onClick: () => {
              st.manager = id;
              st.lookup = null;
              paintSeg();
              refresh();
            },
          },
          label,
        ),
      );
    }
    clear(projectRow);
    if (st.manager === "npm") {
      const sel = h("select", {
        class: "pk-select",
        "aria-label": "npm project folder",
        onChange: (e) => {
          st.cwd = e.target.value;
          st.global = st.cwd === "(global)";
          refresh();
        },
      });
      const opts = [...new Set([...st.projects, st.cwd].filter((x) => x && x !== "(global)"))];
      for (const p of opts)
        sel.append(h("option", { value: p, selected: !st.global && p === st.cwd }, p));
      sel.append(h("option", { value: "(global)", selected: st.global }, "Global tools (npm -g)"));
      projectRow.append(
        h("label", { class: "pk-lab" }, "Project"),
        sel,
        h("button", { class: "btn sm", type: "button", onClick: newProject }, "New"),
      );
    } else {
      projectRow.append(
        h(
          "span",
          { class: "muted small" },
          "All Python packages go into your private virtual environment (~/.venv), which is active in every terminal.",
        ),
      );
    }
  }

  async function newProject() {
    const { promptDialog } = await import("../lib/modal.mjs");
    const name = await promptDialog({
      title: "New Node project folder",
      label: "Folder name inside projects/",
      placeholder: "my-app",
      validate: (v) =>
        /^[A-Za-z0-9._-]{1,50}$/.test(v) ? null : "Letters, numbers, dot, dash, underscore",
    });
    if (!name) return;
    st.cwd = `projects/${name}`;
    st.global = false;
    paintSeg();
    refresh();
  }

  let lookTimer;
  input.addEventListener("input", () => {
    clearTimeout(lookTimer);
    const v = input.value.trim();
    st.lookup = null;
    if (v.length < 2) {
      clear(lookupBox);
      return;
    }
    lookTimer = setTimeout(() => doLookup(v), 400);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      install([input.value.trim()]);
    }
  });

  async function doLookup(v) {
    try {
      const r = await term.check(st.manager, v);
      if (input.value.trim() !== v) return;
      st.lookup = r;
      clear(lookupBox);
      if (!r.exists)
        lookupBox.append(
          h(
            "div",
            { class: "pk-bad" },
            `“${r.name}” was not found on ${st.manager === "pip" ? "PyPI" : "npm"}. Check the spelling.`,
          ),
        );
      else
        lookupBox.append(
          h(
            "div",
            { class: "pk-ok" },
            h("strong", null, `${r.name} ${r.version}`),
            r.summary ? ` — ${r.summary}` : "",
            r.license ? h("span", { class: "muted" }, ` · ${r.license}`) : null,
          ),
        );
    } catch (e) {
      clear(lookupBox);
      lookupBox.append(
        h(
          "div",
          { class: "muted small" },
          `Could not look that up (${e.message}). You can still try installing it.`,
        ),
      );
    }
  }

  async function runJob(body, title) {
    if (st.busy) {
      toast.warn("Install running", "Wait for the current install to finish or cancel it.");
      return;
    }
    st.busy = true;
    paintBusy();
    clear(logBox);
    logBox.hidden = false;
    logHead.hidden = false;
    clear(logHead);
    const cancel = h(
      "button",
      {
        class: "btn sm danger",
        type: "button",
        onClick: async () => {
          try {
            await term.cancelJob(st.job.id);
          } catch (e) {
            toast.fail("Cancel", e.message);
          }
        },
      },
      "Cancel",
    );
    logHead.append(h("strong", null, title), h("span", { class: "pk-state" }, "starting…"), cancel);
    let job;
    try {
      job = await term.startJob(body);
    } catch (e) {
      st.busy = false;
      paintBusy();
      logBox.hidden = true;
      logHead.hidden = true;
      toast.fail("Install", e.message);
      return;
    }
    st.job = job;
    logHead.querySelector(".pk-state").textContent = "running…";
    st.abort = new AbortController();
    let final = null;
    try {
      await streamJob(job.id, {
        signal: st.abort.signal,
        onLog: (d) => {
          logBox.append(document.createTextNode(stripAnsi(d)));
          if (logBox.textContent.length > 120000)
            logBox.textContent = logBox.textContent.slice(-90000);
          logBox.scrollTop = logBox.scrollHeight;
        },
        onEnd: (e) => {
          final = e;
        },
      });
    } catch (e) {
      if (e.name !== "AbortError")
        toast.warn(
          "Lost the live log",
          "The install continues on the server. Reopen this panel to check.",
        );
    }
    st.busy = false;
    const ok = final?.state === "done";
    logHead.querySelector(".pk-state").textContent = final
      ? `${final.state}${final.code !== null && final.code !== undefined ? ` (exit ${final.code})` : ""}`
      : "unknown";
    cancel.remove();
    logHead.classList.toggle("ok", ok);
    logHead.classList.toggle("bad", !ok);
    paintBusy();
    if (ok) {
      toast.ok("Done", title);
      onInstalled?.(body);
    } else if (final) toast.fail("Install did not finish", `${title}: ${final.state}`);
    await refresh({ fresh: true });
  }

  function paintBusy() {
    installBtn.disabled = st.busy;
    installBtn.textContent = st.busy ? "Working…" : "Install";
    for (const b of envBox.querySelectorAll("button")) b.disabled = st.busy;
  }

  async function install(specs, extra = {}) {
    specs = specs.filter(Boolean);
    if (!specs.length) {
      input.focus();
      return;
    }
    if (st.lookup && !st.lookup.exists && specs.length === 1) {
      toast.warn("Not found", "That package name does not exist.");
      return;
    }
    const body = { manager: st.manager, packages: specs, ...extra };
    if (st.manager === "npm") {
      body.cwd = st.global ? undefined : st.cwd;
      body.global = st.global;
    }
    await runJob(body, `${st.manager} install ${specs.join(" ")}`);
    input.value = "";
    clear(lookupBox);
  }

  async function uninstall(name) {
    const ok = await confirmDialog({
      title: `Remove ${name}?`,
      message:
        st.manager === "pip"
          ? "It is removed from your virtual environment."
          : `It is removed from ${st.global ? "your global tools" : st.cwd}.`,
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    const body = { manager: st.manager, packages: [name], action: "uninstall" };
    if (st.manager === "npm") {
      body.cwd = st.global ? undefined : st.cwd;
      body.global = st.global;
    }
    await runJob(body, `${st.manager} uninstall ${name}`);
  }

  async function installEnv(env) {
    const ok = await confirmDialog({
      title: `Install “${env.title}”?`,
      message: `${env.packages.join(", ")}. About ${env.sizeMb} MB of downloads${env.sizeMb > 500 ? " — this takes a few minutes" : ""}.`,
      confirmLabel: "Install",
    });
    if (!ok) return;
    const prev = st.manager;
    st.manager = env.manager;
    const body = {
      preset: env.id,
      ...(env.manager === "npm" ? { cwd: st.global ? "projects/scratch" : st.cwd } : {}),
    };
    paintSeg();
    await runJob(body, `Set: ${env.title}`);
    st.manager = prev;
  }

  let refreshSeq = 0;
  async function refresh({ fresh = false } = {}) {
    const seq = ++refreshSeq; // only the newest answer may paint: an older, slower one must not bring back a stale list
    if (!list.childElementCount) list.append(h("div", { class: "muted small" }, "Loading…"));
    try {
      if (st.manager === "pip") {
        const r = await term.pip(fresh);
        if (seq !== refreshSeq) return;
        st.installed = r.packages;
        render(r.packages, r.venv?.createdNow ? "Your Python environment was just created." : "");
      } else {
        const r = await term.npm(st.global ? undefined : st.cwd, st.global);
        if (seq !== refreshSeq) return;
        st.projects = r.projects || st.projects;
        st.installed = r.packages;
        if (r.cwd && r.cwd !== "(global)" && !st.global) st.cwd = r.cwd;
        render(r.packages, r.note || "");
        paintSeg();
      }
    } catch (e) {
      if (seq !== refreshSeq) return;
      clear(list);
      list.append(h("div", { class: "pk-bad" }, e.message));
    }
  }

  function render(pkgs, note) {
    clear(list);
    if (note) list.append(h("div", { class: "muted small" }, note));
    if (!pkgs.length) {
      list.append(h("div", { class: "muted small" }, "Nothing installed here yet."));
      return;
    }
    for (const p of pkgs) {
      list.append(
        h(
          "div",
          { class: "pk-item" },
          h("span", { class: "pk-name" }, p.name),
          h("span", { class: "pk-ver" }, p.version || (p.missing ? "missing" : "")),
          h(
            "button",
            {
              class: "xp-btn",
              type: "button",
              title: `Remove ${p.name}`,
              "aria-label": `Remove ${p.name}`,
              onClick: () => uninstall(p.name),
            },
            "✕",
          ),
        ),
      );
    }
  }

  async function loadEnvs() {
    try {
      st.envs = (await term.environments()).environments;
      clear(envBox);
      for (const env of st.envs) {
        envBox.append(
          h(
            "div",
            { class: "pk-env" },
            h(
              "div",
              { class: "pk-env-top" },
              h("strong", null, env.title),
              h("span", { class: "chip" }, env.manager),
              h("span", { class: "muted small" }, `~${env.sizeMb} MB`),
            ),
            h("div", { class: "muted small" }, env.summary),
            h("div", { class: "pk-env-pkgs" }, env.packages.join(" · ")),
            h(
              "button",
              { class: "btn sm", type: "button", onClick: () => installEnv(env) },
              "Install set",
            ),
          ),
        );
      }
    } catch {
      /* optional */
    }
  }

  paintSeg();
  loadEnvs();
  refresh();
  return {
    el: root,
    refresh,
    install,
    focus: () => input.focus(),
    prefill: (manager, name) => {
      st.manager = manager;
      paintSeg();
      input.value = name;
      refresh();
      doLookup(name);
    },
    dispose: () => st.abort?.abort(),
  };
}
