// The lab workspace: canvas in the middle, inspector on the right, a tabbed dock underneath.
import {
  h,
  get,
  post,
  patch,
  del,
  mount,
  session,
  fmt,
  badge,
  callout,
  dialog,
  confirmDialog,
  promptDialog,
  attempt,
  toast,
  download,
  api,
  describeError,
  subscribeTopic,
  unsubscribeTopic,
  onSocket,
  table,
  isStaff,
} from "./kit.js";
import { createCanvas } from "./canvas.js";
import { inspectorPanel } from "./inspector.js";
import { KIND_LABEL } from "./netutil.js";
import { tidyLayout } from "./layout.js";

const DOCK_TABS = [
  ["terminal", "Terminal"],
  ["traffic", "Send traffic"],
  ["tables", "Device tables"],
  ["captures", "Captures"],
  ["config", "Configuration"],
  ["analysis", "Analysis"],
  ["docs", "Documentation"],
  ["notes", "Notes"],
  ["scenario", "Lab brief"],
  ["history", "History and logs"],
];

const EXPORTS = [
  ["documentation", "As-built documentation (Markdown)"],
  ["inventory", "Device inventory (CSV)"],
  ["cables", "Cable schedule (CSV)"],
  ["ip-plan", "IP plan (CSV)"],
  ["vlans", "VLAN plan (CSV)"],
  ["svg", "Diagram (SVG)"],
  ["mermaid", "Diagram (Mermaid)"],
  ["dot", "Diagram (Graphviz DOT)"],
];

export async function workspacePage({ id, query }) {
  const state = {
    project: null,
    selection: null,
    mode: "select",
    cableFrom: null,
    placeKind: "router",
    dock: query.tab || "terminal",
    dockOpen: true,
    dockTall: false,
    panels: {},
    listeners: new Set(),
    pendingTerminal: null,
    lastTrace: null,
    destroyed: false,
  };
  session.owner = query.owner || null;

  const ctx = {
    projectId: () => id,
    project: () => state.project,
    topology: () => state.project?.topology,
    selection: () => state.selection,
    mode: () => state.mode,
    cableFrom: () => state.cableFrom,
    placeKind: () => state.placeKind,
    scenario: () => state.project?.scenario,
    readOnly: () => !!session.owner && session.owner !== session.me.id && !isStaff(),
    select(sel) {
      state.selection = sel;
      canvas.redraw();
      inspector.update();
      emit("selection");
    },
    setMode(m) {
      state.mode = m;
      if (m !== "cable") state.cableFrom = null;
      drawToolbar();
      canvas.redraw();
    },
    setCableFrom(dev) {
      state.cableFrom = dev;
      canvas.redraw();
    },
    cancelCable() {
      state.cableFrom = null;
    },
    on(fn) {
      state.listeners.add(fn);
      return () => state.listeners.delete(fn);
    },
    openTab(tab) {
      setDock(tab);
    },
    openTerminal(dev) {
      state.pendingTerminal = dev;
      setDock("terminal");
      state.panels.terminal?.openDevice?.(dev);
    },
    canvas: null,
    setLastTrace(t) {
      state.lastTrace = t;
      emit("trace");
    },
    lastTrace: () => state.lastTrace,
    async refresh({ quiet } = {}) {
      try {
        state.project = await get(`/projects/${id}`);
        if (
          state.selection?.type === "device" &&
          !state.project.topology.devices[state.selection.id]
        )
          state.selection = null;
        if (
          state.selection?.type === "link" &&
          !state.project.topology.links.find((l) => l.id === state.selection.id)
        )
          state.selection = null;
        topBar();
        canvas.redraw();
        inspector.update();
        emit("project");
      } catch (e) {
        if (!quiet) toast(describeError(e), "err");
        throw e;
      }
    },
  };
  const emit = (type) => {
    for (const fn of state.listeners) fn(type);
  };

  // First load, with a recovery screen if the project cannot be opened.
  let first;
  try {
    first = await get(`/projects/${id}`);
  } catch (e) {
    return recoveryScreen(id, e);
  }
  state.project = first;

  const canvas = createCanvas(ctx);
  ctx.canvas = canvas;
  const inspector = inspectorPanel(ctx);

  // ---------------------------------------------------------------- layout
  const topBarEl = h("div", { class: "ws-top" });
  const toolbar = h("div", { class: "toolbar" });
  const legend = h(
    "div",
    { class: "legend" },
    h("span", null, h("i", { style: { background: "#55697d" } }), "cable up"),
    h("span", null, h("i", { style: { background: "var(--warn)" } }), "lossy"),
    h("span", null, h("i", { style: { background: "var(--down)" } }), "down"),
  );
  const main = h("div", { class: "ws-main" }, canvas.node, toolbar, legend);
  const side = h("aside", { class: "ws-side", "aria-label": "Inspector" }, inspector.node);
  const dockTabs = h("div", { class: "dock-tabs" });
  const dockBody = h("div", { class: "dock-body" });
  const dock = h("section", { class: "ws-dock", "aria-label": "Tools" }, dockTabs, dockBody);
  const node = h(
    "div",
    { class: "ws" },
    topBarEl,
    h("div", { class: "ws-body" }, main, side),
    dock,
  );

  function topBar() {
    const p = state.project;
    const v = p.validation || { errors: [], warnings: [] };
    const sc = p.scenario;
    mount(
      topBarEl,
      h(
        "a",
        { class: "btn ghost sm", href: sc ? "#/labs" : "#/projects" },
        sc ? "‹ Labs" : "‹ Projects",
      ),
      h("h2", null, p.name),
      sc
        ? badge(`Lab: ${sc.title.length > 38 ? `${sc.title.slice(0, 38)}…` : sc.title}`, "info")
        : p.template
          ? badge(`template ${p.template}`)
          : null,
      session.owner && session.owner !== session.me.id
        ? badge(`viewing ${session.owner}'s project`, "warn")
        : null,
      h(
        "span",
        { class: "muted small" },
        `${p.summary.devices} devices, ${p.summary.links} cables${p.summary.linksDown ? `, ${p.summary.linksDown} down` : ""}`,
      ),
      h(
        "button",
        {
          class: `btn sm ${v.errors.length ? "danger" : ""}`,
          type: "button",
          onclick: () => showValidation(v),
          title: "Design checks: duplicate addresses, speed mismatches, unconnected ports",
        },
        v.errors.length
          ? `${v.errors.length} design error${v.errors.length === 1 ? "" : "s"}`
          : v.warnings.length
            ? `${v.warnings.length} design warning${v.warnings.length === 1 ? "" : "s"}`
            : "Design checks pass",
      ),
      h("span", { class: "grow" }),
      h("button", { class: "btn sm", type: "button", onclick: takeSnapshot }, "Save snapshot"),
      exportMenu(),
      h("button", { class: "btn sm", type: "button", onclick: renameProject }, "Rename"),
      h("button", { class: "btn sm danger", type: "button", onclick: resetProject }, "Reset"),
    );
  }

  function exportMenu() {
    const select = h(
      "select",
      {
        class: "btn sm",
        "aria-label": "Export",
        style: { width: "auto" },
        onchange: async (e) => {
          const what = e.target.value;
          e.target.value = "";
          if (!what) return;
          if (what === "project") {
            const data = await attempt(() => get(`/projects/${id}/export`));
            if (data)
              download(
                `${state.project.name.replace(/[^\w.-]+/g, "_")}.netlab.json`,
                JSON.stringify(data, null, 2),
                "application/json",
              );
            return;
          }
          const res = await attempt(() => api(`/projects/${id}/export/${what}`, { raw: true }));
          if (res) {
            const cd = res.headers.get("Content-Disposition") || "";
            const name = (cd.match(/filename="([^"]+)"/) || [])[1] || `${what}.txt`;
            download(name, await res.blob());
          }
        },
      },
      h("option", { value: "" }, "Export…"),
      h("option", { value: "project" }, "Project file (JSON)"),
      EXPORTS.map(([k, l]) => h("option", { value: k }, l)),
    );
    return select;
  }

  function showValidation(v) {
    const rows = [
      ...v.errors.map((e) => ({ ...e, level: "error" })),
      ...v.warnings.map((w) => ({ ...w, level: "warning" })),
    ];
    dialog({
      title: "Design checks",
      wide: true,
      content: rows.length
        ? table(
            [
              {
                label: "Severity",
                render: (r) => badge(r.level, r.level === "error" ? "bad" : "warn"),
              },
              { label: "Check", render: (r) => h("code", null, r.code) },
              { label: "What was found", render: (r) => r.message },
              {
                label: "Where",
                render: (r) =>
                  r.ref
                    ? h(
                        "button",
                        { class: "btn sm", type: "button", onclick: () => focusRef(r.ref) },
                        r.ref,
                      )
                    : "",
              },
            ],
            rows,
            { dense: true },
          )
        : callout(
            "good",
            "No errors or warnings. Every cable, address and VLAN passes the design checks.",
          ),
      buttons: [{ label: "Close" }],
    });
  }

  function focusRef(ref) {
    const t = ctx.topology();
    if (t.devices[ref]) ctx.select({ type: "device", id: ref });
    else if (t.links.find((l) => l.id === ref)) ctx.select({ type: "link", id: ref });
    document.querySelector(".scrim")?.remove();
  }

  async function takeSnapshot() {
    const label = await promptDialog("Save snapshot", {
      label: "Label",
      value: `Snapshot ${new Date().toLocaleTimeString()}`,
    });
    if (label === null) return;
    if (
      await attempt(
        () => post(`/projects/${id}/snapshots`, { label: label.trim() || "Snapshot" }),
        { ok: "Snapshot saved" },
      )
    )
      emit("snapshots");
  }

  async function renameProject() {
    const name = await promptDialog("Rename project", {
      label: "Project name",
      value: state.project.name,
    });
    if (!name || name === state.project.name) return;
    if (await attempt(() => patch(`/projects/${id}`, { name: name.trim() }))) ctx.refresh();
  }

  async function resetProject() {
    const sc = state.project.scenario;
    const ok = await confirmDialog(
      "Reset project",
      sc
        ? "Restart this lab from the beginning? Your configuration, captures and hint count are cleared."
        : "Reset this project to its starting template? Your changes are discarded.",
      { confirmLabel: "Reset", danger: true },
    );
    if (!ok) return;
    if (await attempt(() => post(`/projects/${id}/reset`), { ok: "Project reset" })) {
      await ctx.refresh();
      emit("reset");
    }
  }

  // ---------------------------------------------------------------- toolbar
  function drawToolbar() {
    const modeBtn = (key, label, title) =>
      h(
        "button",
        {
          type: "button",
          class: state.mode === key ? "on" : "",
          title,
          onclick: () => ctx.setMode(key),
        },
        label,
      );
    const palette = h(
      "select",
      {
        "aria-label": "Device to place",
        style: { width: "auto" },
        class: "btn sm",
        onchange: (e) => {
          state.placeKind = e.target.value;
          ctx.setMode("place");
        },
      },
      [
        ["router", "Router"],
        ["switch", "Switch"],
        ["l3switch", "Layer 3 switch"],
        ["firewall", "Firewall"],
        ["pc", "PC"],
        ["server", "Server"],
      ].map(([k, l]) =>
        h("option", { value: k, selected: k === state.placeKind }, `Add ${l.toLowerCase()}`),
      ),
    );
    const hint =
      state.mode === "cable"
        ? state.cableFrom
          ? `Now click the second device (${state.cableFrom} is the first).`
          : "Click the first device, then the second."
        : state.mode === "place"
          ? `Click empty canvas to place a ${KIND_LABEL[state.placeKind].toLowerCase()}.`
          : "";
    mount(
      toolbar,
      h(
        "div",
        { class: "seg" },
        modeBtn("select", "Select", "Select and drag devices"),
        modeBtn("cable", "Cable", "Connect two devices"),
        modeBtn("place", "Place", "Place a new device"),
      ),
      palette,
      h(
        "div",
        { class: "seg" },
        h(
          "button",
          { type: "button", onclick: () => canvas.zoomBy(1.2), "aria-label": "Zoom in" },
          "+",
        ),
        h(
          "button",
          { type: "button", onclick: () => canvas.zoomBy(1 / 1.2), "aria-label": "Zoom out" },
          "−",
        ),
        h("button", { type: "button", onclick: () => canvas.fit() }, "Fit"),
      ),
      h(
        "button",
        {
          class: "btn sm",
          type: "button",
          title: "Arrange devices in layers from the best-connected device",
          onclick: () => tidyLayout(ctx),
        },
        "Tidy layout",
      ),
      h(
        "button",
        {
          class: `btn sm ${canvas.labelsOn() ? "on" : ""}`,
          type: "button",
          onclick: () => {
            canvas.setLabels(!canvas.labelsOn());
            drawToolbar();
          },
        },
        "Port labels",
      ),
      hint ? h("span", { class: "badge info" }, hint) : null,
    );
  }

  // ---------------------------------------------------------------- dock
  const loaders = {
    terminal: () => import("./terminal.js").then((m) => m.terminalPanel(ctx)),
    traffic: () => import("./traffic.js").then((m) => m.trafficPanel(ctx)),
    tables: () => import("./tables.js").then((m) => m.tablesPanel(ctx)),
    captures: () => import("./captures.js").then((m) => m.capturesPanel(ctx)),
    analysis: () => import("./analysis.js").then((m) => m.analysisPanel(ctx)),
    docs: () => import("./docs.js").then((m) => m.docsPanel(ctx)),
    config: () => import("./config-tools.js").then((m) => m.configPanel(ctx)),
    notes: () => import("./notes-panel.js").then((m) => m.notesPanel(ctx)),
    scenario: () => import("./scenario.js").then((m) => m.scenarioPanel(ctx)),
    history: () => import("./history.js").then((m) => m.historyPanel(ctx)),
  };

  function drawDockTabs() {
    mount(
      dockTabs,
      DOCK_TABS.filter(([k]) => k !== "scenario" || state.project.scenario).map(([k, l]) =>
        h(
          "button",
          {
            type: "button",
            class: `tab ${state.dock === k && state.dockOpen ? "on" : ""}`,
            onclick: () => setDock(k),
          },
          l,
        ),
      ),
      h("span", { class: "grow" }),
      h(
        "button",
        {
          class: "btn ghost sm",
          type: "button",
          title: "Make the tool area taller or shorter",
          onclick: () => {
            state.dockTall = !state.dockTall;
            dock.style.height = state.dockTall ? "62vh" : "";
            state.dockOpen = true;
            dock.classList.remove("collapsed");
            drawDockTabs();
          },
        },
        state.dockTall ? "Shorter" : "Taller",
      ),
      h(
        "button",
        {
          class: "btn ghost sm",
          type: "button",
          onclick: () => {
            state.dockOpen = !state.dockOpen;
            dock.classList.toggle("collapsed", !state.dockOpen);
            drawDockTabs();
          },
        },
        state.dockOpen ? "Collapse" : "Expand",
      ),
    );
  }

  async function setDock(tab) {
    state.dock = tab;
    state.dockOpen = true;
    dock.classList.remove("collapsed");
    drawDockTabs();
    if (!state.panels[tab]) {
      mount(dockBody, h("p", { class: "muted" }, "Loading…"));
      try {
        state.panels[tab] = await loaders[tab]();
      } catch (e) {
        mount(dockBody, callout("bad", describeError(e)));
        return;
      }
    }
    if (state.dock !== tab) return;
    const panel = state.panels[tab];
    dockBody.classList.toggle("flush", !!panel.flush);
    mount(dockBody, panel.node);
    panel.onShow?.();
  }

  // ---------------------------------------------------------------- realtime: a trainer watching sees learners' changes
  const topic = `project:${state.project.owner}.${id}`;
  subscribeTopic(topic);
  const off = onSocket((msg) => {
    if (msg.t !== "event" || msg.topic !== topic || state.destroyed) return;
    emit("live");
    state.panels.history?.pushLive?.(msg);
    const mine = msg.data?.by === session.me.id;
    if (!mine && ["topology", "config", "cli"].includes(msg.type)) {
      toast(`${msg.data?.by || "Someone"} changed the lab (${msg.type}). Reloading.`);
      ctx.refresh({ quiet: true }).catch(() => {});
    }
  });

  topBar();
  drawToolbar();
  drawDockTabs();
  canvas.redraw();
  inspector.update();
  setTimeout(() => setDock(state.dock in loaders ? state.dock : "terminal"), 0);
  ctx.on((type) => {
    if (type === "project") drawDockTabs();
  });

  return {
    node,
    cleanup() {
      state.destroyed = true;
      session.owner = null;
      off();
      unsubscribeTopic(topic);
      canvas.destroy();
      for (const p of Object.values(state.panels)) p.destroy?.();
    },
  };
}

// ---------------------------------------------------------------- recovery when a project cannot load
async function recoveryScreen(id, error) {
  const page = h("div", { class: "page stack" });
  page.append(
    h(
      "div",
      { class: "page-head" },
      h(
        "div",
        null,
        h("h1", null, "This project could not be opened"),
        h("div", { class: "sub" }, "The lab service refused to load it, so nothing is lost yet."),
      ),
    ),
  );
  page.append(callout("bad", h("b", null, "Service said: "), describeError(error)));
  if (/prefix length/i.test(error.message || "")) {
    page.append(
      callout(
        "warn",
        "A host has an IP address but no prefix length. This happens when a DHCP request on a statically addressed host gets no answer: the lease handling clears the prefix length and leaves the address behind. Restoring a snapshot taken earlier, or resetting the project, brings it back.",
      ),
    );
  }
  const snapshotsBox = h("div", null, h("p", { class: "muted" }, "Looking for snapshots…"));
  page.append(
    h(
      "section",
      { class: "card" },
      h("div", { class: "card-h" }, h("h3", null, "Snapshots you can restore")),
      h("div", { class: "card-b" }, snapshotsBox),
    ),
  );
  get(`/projects/${id}/snapshots`)
    .then(({ snapshots }) => {
      mount(
        snapshotsBox,
        snapshots.length
          ? table(
              [
                { label: "Label", key: "label" },
                { label: "Saved", render: (s) => fmt.ago(new Date(s.createdAt).toISOString()) },
                {
                  label: "",
                  render: (s) =>
                    h(
                      "button",
                      {
                        class: "btn sm primary",
                        type: "button",
                        onclick: async () => {
                          if (
                            await attempt(
                              () =>
                                post(
                                  `/projects/${id}/snapshots/${encodeURIComponent(s.id)}/restore`,
                                ),
                              { ok: "Snapshot restored" },
                            )
                          )
                            location.reload();
                        },
                      },
                      "Restore",
                    ),
                },
              ],
              snapshots,
              { dense: true },
            )
          : h("p", { class: "muted" }, "This project has no snapshots."),
      );
    })
    .catch((e) =>
      mount(
        snapshotsBox,
        h("p", { class: "muted" }, `Could not list snapshots: ${describeError(e)}`),
      ),
    );
  page.append(
    h(
      "div",
      { class: "btn-row" },
      h(
        "button",
        {
          class: "btn danger",
          type: "button",
          onclick: async () => {
            if (
              (await confirmDialog(
                "Reset project",
                "Reset this project to its starting point? Your configuration is discarded.",
                { confirmLabel: "Reset", danger: true },
              )) &&
              (await attempt(() => post(`/projects/${id}/reset`), { ok: "Project reset" }))
            )
              location.reload();
          },
        },
        "Reset to starting point",
      ),
      h("a", { class: "btn", href: "#/projects" }, "Back to projects"),
    ),
  );
  return page;
}
