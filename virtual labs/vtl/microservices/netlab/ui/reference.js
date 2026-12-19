// Reference: canvas shortcuts, and a live command explorer that asks a real simulated device what it accepts at each step.
import {
  h,
  get,
  post,
  mount,
  field,
  badge,
  callout,
  card,
  pageHead,
  empty,
  tabs,
  table,
  attempt,
  describeError,
  kv,
  clear,
} from "./kit.js";
import { isHost, physicalInterfaces, KIND_LABEL } from "./netutil.js";

export const SHORTCUTS = [
  ["Drag a device", "Move it. Positions snap to a 10 pixel grid; hold Alt to place it freely."],
  ["Drag empty canvas", "Pan the view."],
  ["Mouse wheel", "Zoom around the pointer."],
  ["Click a device or cable", "Select it and show its settings on the right."],
  ["Double-click a device", "Open its terminal in the tool area."],
  ["+ and − keys", "Zoom in and out (click the canvas first so it has focus)."],
  ["0 key", "Fit the whole network in view."],
  ["Arrow keys", "Pan the canvas by a small step."],
  ["Escape", "Leave Cable or Place mode and cancel a half-made cable."],
  ["Ctrl+K or Cmd+K", "Open the search palette from any screen."],
  [
    "Tab in a terminal",
    "Complete the command or list what can follow. Asks the simulated device, so the answer depends on its mode.",
  ],
  ["Up and down in a terminal", "Recall earlier commands for that device."],
  ["Ctrl+L in a terminal", "Clear the screen."],
];

const MODES = {
  user: { label: "User EXEC (R1>)", lines: [] },
  privileged: { label: "Privileged EXEC (R1#)", lines: ["enable"] },
  config: { label: "Global configuration", lines: ["enable", "configure terminal"] },
  interface: {
    label: "Interface configuration",
    lines: ["enable", "configure terminal", "interface {IFC}"],
  },
};

export async function referencePage() {
  const page = h("div", { class: "page stack" });
  const body = h("div");
  let tab = "commands";
  let cleanup = null;
  const draw = async () => {
    if (cleanup) {
      await cleanup();
      cleanup = null;
    }
    if (tab === "shortcuts") mount(body, shortcuts());
    else cleanup = (await commandExplorer(body)) || null;
  };
  page.append(
    pageHead(
      "Reference",
      "How the canvas responds, and what each simulated device actually accepts.",
    ),
    tabs(
      [
        ["commands", "Command explorer"],
        ["shortcuts", "Canvas and keyboard"],
      ],
      tab,
      (k) => {
        tab = k;
        draw();
      },
    ),
    body,
  );
  await draw();
  return { node: page, cleanup: () => cleanup?.() };
}

function shortcuts() {
  return card(
    null,
    table(
      [
        { label: "Action", render: ([action]) => h("b", null, action) },
        { label: "What it does", render: ([, what]) => what },
      ],
      SHORTCUTS,
      { dense: true },
    ),
    { flat: true },
  );
}

async function commandExplorer(body) {
  const { projects } = await get("/projects");
  if (!projects.length) {
    mount(
      body,
      empty(
        "You need a project first",
        "The explorer asks a device in one of your projects what it accepts.",
        h("a", { class: "btn primary", href: "#/templates" }, "Start from a template"),
      ),
    );
    return null;
  }

  const project = field("Project", {
    type: "select",
    options: projects.map((p) => [p.id, p.name]),
  });
  const device = field("Device", { type: "select", options: [] });
  const mode = field("Mode", {
    type: "select",
    options: Object.entries(MODES).map(([k, v]) => [k, v.label]),
  });
  const typed = field("Or type the start of a command", { placeholder: "show ip " });
  const crumbs = h("div", { class: "row wrap" });
  const options = h("div", { class: "row wrap" });
  const status = h("div");
  const state = { topology: null, tokens: [], activeDevice: null };

  const base = () => `/projects/${project.get()}/devices/${encodeURIComponent(device.get())}`;

  async function loadProject() {
    mount(status, h("p", { class: "muted" }, "Reading the project…"));
    try {
      const p = await get(`/projects/${project.get()}`);
      state.topology = p.topology;
      const devs = Object.values(p.topology.devices);
      const sel = device.input;
      clear(sel);
      for (const d of devs)
        sel.append(h("option", { value: d.id }, `${d.id} (${KIND_LABEL[d.kind]})`));
      sel.value = (devs.find((d) => !isHost(d)) || devs[0])?.id;
      mount(status, "");
      await enterMode();
    } catch (e) {
      mount(status, callout("bad", describeError(e)));
    }
  }

  async function enterMode() {
    state.tokens = [];
    typed.set("");
    const dev = state.topology?.devices[device.get()];
    if (!dev) return;
    mode.node.hidden = isHost(dev);
    mount(status, h("p", { class: "muted" }, "Putting the device in that mode…"));
    try {
      await post(`${base()}/cli/reset`);
      state.activeDevice = base();
      if (!isHost(dev)) {
        const first = physicalInterfaces(dev)[0]?.name || "";
        const lines = MODES[mode.get()].lines.map((l) => l.replace("{IFC}", first));
        if (lines.length) await post(`${base()}/cli`, { lines });
      }
      mount(status, "");
      await refresh();
    } catch (e) {
      mount(status, callout("bad", describeError(e)));
    }
  }

  async function refresh() {
    const line = state.tokens.length ? `${state.tokens.join(" ")} ` : "";
    mount(
      crumbs,
      h(
        "button",
        {
          class: "btn sm",
          type: "button",
          disabled: !state.tokens.length,
          onclick: () => {
            state.tokens.pop();
            refresh();
          },
        },
        "‹ Back",
      ),
      h("code", null, state.tokens.length ? state.tokens.join(" ") : "(start of a command)"),
    );
    mount(options, h("p", { class: "muted" }, "Asking the device…"));
    try {
      const r = await get(`${base()}/cli/complete?line=${encodeURIComponent(line)}`);
      mount(
        options,
        r.options.length
          ? r.options.map((o) =>
              h(
                "button",
                {
                  class: "btn sm",
                  type: "button",
                  onclick: () => {
                    if (/^<.*>$/.test(o)) return;
                    state.tokens.push(o);
                    refresh();
                  },
                  title: /^<.*>$/.test(o) ? "This is a value you type, not a keyword" : "",
                },
                o,
              ),
            )
          : h(
              "span",
              { class: "muted" },
              "Nothing more is accepted here: this is a complete command.",
            ),
      );
      mount(
        status,
        h(
          "div",
          { class: "row small muted" },
          "The device prompt would be ",
          h("code", null, r.prompt),
        ),
      );
    } catch (e) {
      mount(options, callout("bad", describeError(e)));
    }
  }

  typed.input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      state.tokens = typed.get().trim().split(/\s+/).filter(Boolean);
      refresh();
    }
  });
  project.input.addEventListener("change", loadProject);
  device.input.addEventListener("change", enterMode);
  mode.input.addEventListener("change", enterMode);

  mount(
    body,
    h(
      "div",
      { class: "stack" },
      callout(
        "",
        "This asks a real simulated device what it would accept next, using the same completion the terminal uses. The device session is reset when you leave this screen. Your configuration is not changed.",
      ),
      h("div", { class: "form-grid" }, project.node, device.node, mode.node),
      card(
        "Choose a keyword to go deeper",
        h("div", { class: "stack" }, crumbs, options, typed.node, status),
      ),
    ),
  );
  await loadProject();
  return async () => {
    if (state.activeDevice) await post(`${state.activeDevice}/cli/reset`).catch(() => {});
  };
}
