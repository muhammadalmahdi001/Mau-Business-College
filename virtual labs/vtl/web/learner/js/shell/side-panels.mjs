// Side panels for the terminal workbench: resources (disk, memory, downloads, limits), starter templates,
// and the trainer view (see every live terminal, watch one read-only, ask for assistance, review its history).
import { h, clear } from "../lib/dom.mjs";
import * as toast from "../lib/toast.mjs";
import { confirmDialog, openModal, promptDialog } from "../lib/modal.mjs";
import { bytes, relTime } from "../lib/format.mjs";
import { term } from "./client.mjs";
import { TermView } from "./term-view.mjs";

const meter = (label, used, total, unit = bytes, warnAt = 0.8) => {
  const pct = total ? Math.min(100, (used / total) * 100) : 0;
  return h(
    "div",
    { class: "rs-meter" },
    h(
      "div",
      { class: "rs-top" },
      h("span", null, label),
      h("span", { class: "muted" }, `${unit(used)} of ${unit(total)}`),
    ),
    h(
      "div",
      {
        class: ["rs-bar", pct >= warnAt * 100 && "warn", pct >= 100 && "full"],
        role: "progressbar",
        "aria-label": label,
        "aria-valuemin": 0,
        "aria-valuemax": 100,
        "aria-valuenow": Math.round(pct),
      },
      h("div", { style: { width: `${pct}%` } }),
    ),
  );
};

export function createResourcesPanel({ onReset } = {}) {
  const root = h("div", { class: "rs" });
  let timer = null;

  async function paint() {
    try {
      const me = await term.me();
      const res = me.resources || { sessions: [], rssBytes: 0, cpuSec: 0 };
      const usage = me.egress.usage || { bytes: 0, denied: 0, quotaBytes: 1 };
      clear(root);
      root.append(
        meter("Disk", me.quota.usedBytes, me.quota.quotaBytes),
        meter("Memory (open terminals)", res.rssBytes, me.limits.memLimitMb * 1048576),
        meter("Downloads (packages)", usage.bytes || 0, usage.quotaBytes || 1),
        h(
          "div",
          { class: "rs-grid" },
          stat(
            "Terminals",
            `${me.sessions.filter((s) => s.state !== "exited").length} of ${me.limits.sessions}`,
          ),
          stat("CPU used", `${res.cpuSec}s`),
          stat("Largest file", `${me.limits.maxFileMb} MB limit`),
          stat(
            "Processes",
            `${res.sessions.reduce((a, s) => a + s.count, 0)} of ${me.limits.processes}`,
          ),
        ),
        h(
          "div",
          { class: "rs-note" },
          h("strong", null, "Sandbox: "),
          me.sandbox.profile === "userns"
            ? "isolated (private /tmp, private process list, read-only system)."
            : `weak (${me.sandbox.reason}). Ask your administrator to fix this before real use.`,
        ),
        h(
          "div",
          { class: "rs-note" },
          h("strong", null, "Network: "),
          me.egress.mode === "proxy"
            ? `package registries only (${(me.egress.allowedHosts || []).length} hosts). ${usage.denied ? `${usage.denied} blocked attempt${usage.denied === 1 ? "" : "s"}.` : ""}`
            : me.egress.mode === "none"
              ? "no outside network."
              : "open.",
        ),
        res.sessions.length
          ? h(
              "div",
              { class: "rs-sessions" },
              h("h4", { class: "pk-h" }, "Per terminal"),
              ...res.sessions.map((s) =>
                h(
                  "div",
                  { class: "rs-s" },
                  h("span", null, s.name),
                  h("span", { class: "muted" }, `${bytes(s.rssBytes)} · ${s.count} proc`),
                  s.top[0]
                    ? h(
                        "span",
                        { class: "muted small" },
                        `top: ${s.top[0].comm} ${s.top[0].rssMb} MB`,
                      )
                    : null,
                ),
              ),
            )
          : null,
        h(
          "div",
          { class: "rs-actions" },
          h("button", { class: "btn sm", type: "button", onClick: paint }, "Refresh"),
          h(
            "button",
            { class: "btn sm danger", type: "button", onClick: reset },
            "Reset workspace…",
          ),
        ),
      );
    } catch (e) {
      clear(root);
      root.append(h("div", { class: "pk-bad" }, e.message));
    }
  }

  const stat = (k, v) =>
    h("div", { class: "rs-stat" }, h("div", { class: "muted small" }, k), h("div", null, v));

  async function reset() {
    const keep = await confirmDialog({
      title: "Reset your workspace?",
      message:
        "This deletes your Python environment, installed Node modules, caches and files outside the projects folder. Your projects folder is kept. Close your terminals first.",
      confirmLabel: "Reset (keep projects)",
      danger: true,
    });
    if (!keep) return;
    try {
      const r = await term.reset(true);
      toast.ok("Workspace reset", `${r.removed.length} item(s) removed`);
      onReset?.();
      paint();
    } catch (e) {
      toast.fail("Reset", e.message);
    }
  }

  paint();
  timer = setInterval(() => {
    if (root.isConnected) paint();
  }, 20000);
  return { el: root, refresh: paint, dispose: () => clearInterval(timer) };
}

export function createTemplatesPanel({ onApplied } = {}) {
  const root = h("div", { class: "tp" });
  async function paint() {
    try {
      const { templates } = await term.templates();
      clear(root);
      root.append(
        h(
          "p",
          { class: "muted small" },
          "Starter projects. Each is copied into your projects folder and never overwrites anything.",
        ),
      );
      for (const t of templates) {
        root.append(
          h(
            "div",
            { class: "tp-card" },
            h(
              "div",
              { class: "pk-env-top" },
              h("strong", null, t.title),
              h("span", { class: "muted small" }, `${t.files} files`),
            ),
            h("div", { class: "muted small" }, t.summary),
            t.needs?.length
              ? h("div", { class: "pk-env-pkgs" }, `needs: ${t.needs.join(", ")}`)
              : null,
            h(
              "button",
              { class: "btn sm", type: "button", onClick: () => apply(t) },
              "Use this template",
            ),
          ),
        );
      }
    } catch (e) {
      clear(root);
      root.append(h("div", { class: "pk-bad" }, e.message));
    }
  }
  async function apply(t) {
    const name = await promptDialog({
      title: `New project from “${t.title}”`,
      label: "Project folder name",
      value: t.id,
      validate: (v) =>
        /^[A-Za-z0-9._-]{1,60}$/.test(v) ? null : "Letters, numbers, dot, dash, underscore",
      confirmLabel: "Create",
    });
    if (!name) return;
    try {
      const r = await term.applyTemplate(t.id, name);
      toast.ok("Project created", r.path);
      onApplied?.(r);
    } catch (e) {
      toast.fail("Template", e.message);
    }
  }
  paint();
  return { el: root, refresh: paint };
}

export function createTrainerPanel() {
  const root = h("div", { class: "tr" });
  let timer = null;
  let viewer = null;

  async function paint() {
    try {
      const { sessions } = await term.sessions(true);
      const live = sessions.filter((s) => s.state !== "exited");
      clear(root);
      root.append(
        h(
          "div",
          { class: "pk-env-top" },
          h("strong", null, `${live.length} live terminal${live.length === 1 ? "" : "s"}`),
          h("button", { class: "btn sm", type: "button", onClick: paint }, "Refresh"),
        ),
      );
      if (!live.length)
        root.append(
          h("div", { class: "muted small" }, "No learners have a terminal open right now."),
        );
      for (const s of live) {
        root.append(
          h(
            "div",
            { class: "tr-card" },
            h(
              "div",
              { class: "pk-env-top" },
              h("strong", null, s.owner.name || s.owner.id),
              h("span", { class: "chip" }, s.profile),
              s.assist ? h("span", { class: "chip ok" }, "assist allowed") : null,
            ),
            h(
              "div",
              { class: "muted small" },
              `${s.name} · ${s.commands} commands · last exit ${s.lastExit ?? "–"} · active ${relTime(s.lastOutputAt)}`,
            ),
            s.fg && s.fg.name !== "bash"
              ? h("div", { class: "tr-fg" }, `running: ${s.fg.name}`)
              : null,
            h(
              "div",
              { class: "tr-actions" },
              h(
                "button",
                { class: "btn sm", type: "button", onClick: () => watch(s, "watch") },
                "Watch",
              ),
              s.assist
                ? h(
                    "button",
                    { class: "btn sm primary", type: "button", onClick: () => watch(s, "assist") },
                    "Help type",
                  )
                : null,
              h("button", { class: "btn sm", type: "button", onClick: () => review(s) }, "History"),
            ),
          ),
        );
      }
    } catch (e) {
      clear(root);
      root.append(h("div", { class: "pk-bad" }, e.message));
    }
  }

  async function review(s) {
    try {
      const r = await term.scrollback(s.id, 600);
      openModal({
        title: `${s.owner.name || s.owner.id} · ${s.name}`,
        wide: true,
        body: h("pre", { class: "tr-history" }, r.text || "(empty)"),
        actions: [{ label: "Close", primary: true }],
      });
    } catch (e) {
      toast.fail("History", e.message);
    }
  }

  function watch(s, mode) {
    const host = h("div", { class: "tr-term" });
    const banner = h(
      "div",
      { class: "tr-banner" },
      mode === "watch"
        ? "Read-only. You see what the learner sees; nothing you type reaches their shell."
        : "You can type. The learner sees everything you do and can switch this off at any time.",
    );
    const wrap = h("div", null, banner, host);
    viewer = null;
    const m = openModal({
      title: `${s.owner.name || s.owner.id} · ${s.name}`,
      wide: true,
      body: wrap,
      onClose: () => {
        viewer?.dispose();
        viewer = null;
      },
      actions: [{ label: "Close", primary: true }],
    });
    setTimeout(async () => {
      viewer = new TermView({
        host,
        sessionId: s.id,
        mode,
        handlers: {
          onExit: () => {
            banner.textContent = "This terminal has ended.";
          },
        },
      });
      await viewer.mount();
    }, 60);
    return m;
  }

  paint();
  timer = setInterval(() => {
    if (root.isConnected) paint();
  }, 15000);
  return {
    el: root,
    refresh: paint,
    dispose: () => {
      clearInterval(timer);
      viewer?.dispose();
    },
  };
}
