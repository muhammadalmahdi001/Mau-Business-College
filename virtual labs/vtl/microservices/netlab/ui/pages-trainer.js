// Trainer and admin screens: class overview, learners, scenario authoring, exam administration, audit log.
import {
  h,
  get,
  post,
  del,
  api,
  mount,
  field,
  badge,
  callout,
  table,
  fmt,
  card,
  stat,
  pageHead,
  empty,
  attempt,
  describeError,
  confirmDialog,
  navigate,
  segmented,
  kv,
  toast,
  dialog,
  download,
  levelBadge,
  barList,
  session,
  ApiError,
  copyText,
} from "./kit.js";
import { catalogue } from "./pages-home.js";

// ---------------------------------------------------------------- overview
export async function trainerOverviewPage() {
  const [overview, cat, learners] = await Promise.all([
    get("/admin/overview"),
    catalogue(),
    get("/admin/learners"),
  ]);
  const page = h("div", { class: "page stack" });
  const statsBox = h("div");
  const pick = field("Scenario", {
    type: "select",
    options: cat.scenarios.map((s) => [s.id, `${s.title} (${s.level})`]),
  });
  const draw = async () => {
    mount(statsBox, h("p", { class: "muted" }, "Loading…"));
    try {
      const s = await get(`/admin/scenarios/${encodeURIComponent(pick.get())}/stats`);
      mount(
        statsBox,
        s.learners
          ? h(
              "div",
              { class: "stack" },
              h(
                "div",
                { class: "cols c3" },
                stat(s.learners, "learners tried it"),
                stat(
                  `${s.solveRatePct}%`,
                  `solved (${s.solved})`,
                  s.solveRatePct < 40 ? "bad" : "",
                ),
                stat(
                  s.medianSolveSeconds === null
                    ? "–"
                    : `${Math.round(s.medianSolveSeconds / 60)} min`,
                  "median time to solve",
                ),
              ),
              s.avgHintsOnSolve !== null
                ? callout("", `Learners who solved it used ${s.avgHintsOnSolve} hints on average.`)
                : null,
              h("h4", null, "Best scores"),
              barList(
                s.leaderboard.map((l) => ({ label: l.learner, value: l.score })),
                { max: Math.max(1, ...s.leaderboard.map((l) => l.max)) },
              ),
            )
          : empty("Nobody has tried this scenario yet"),
      );
    } catch (e) {
      mount(statsBox, callout("bad", describeError(e)));
    }
  };
  pick.input.addEventListener("change", draw);
  draw();
  const hub = overview.hub;
  page.append(
    pageHead("Class overview", "What learners are doing across the lab service.", [
      h("a", { class: "btn", href: "#/trainer/learners" }, "Learners"),
      h("a", { class: "btn", href: "#/trainer/authoring" }, "Write a scenario"),
    ]),
    h(
      "div",
      { class: "cols c3" },
      stat(overview.users, "learners with work saved"),
      stat(overview.projects, "projects"),
      stat(overview.scenarioAttempts, "graded scenario attempts"),
    ),
    h(
      "div",
      { class: "cols c2" },
      card("Scenario results", h("div", { class: "stack" }, pick.node, statsBox)),
      card(
        "Progress by learner",
        learners.learners.length
          ? barList(
              learners.learners.map((l) => ({
                label: l.id,
                value: l.total ? (l.completed / l.total) * 100 : 0,
              })),
              { max: 100, unit: "%" },
            )
          : empty("No learners yet"),
      ),
    ),
    card(
      "Live connections",
      kv([
        ["Open topics", hub.topics],
        ["Subscribers", hub.subscribers],
        ["Sockets", hub.sockets],
        ["Events published", hub.published],
        ["Slow consumers dropped", hub.droppedSlowConsumers],
      ]),
    ),
  );
  return page;
}

// ---------------------------------------------------------------- learners
export async function learnersPage() {
  const { learners } = await get("/admin/learners");
  const detail = h("div");
  const open = async (l) => {
    mount(detail, h("p", { class: "muted" }, `Loading ${l.id}'s projects…`));
    try {
      const { projects } = await api(`/projects?owner=${encodeURIComponent(l.id)}`);
      mount(
        detail,
        card(
          `${l.id}'s projects`,
          table(
            [
              { label: "Project", key: "name" },
              {
                label: "Kind",
                render: (p) =>
                  p.scenario
                    ? badge("lab", "info")
                    : p.template
                      ? badge(p.template)
                      : badge("custom"),
              },
              { label: "Devices", render: (p) => p.summary?.devices ?? "" },
              {
                label: "Edited",
                render: (p) => fmt.ago(new Date(p.updatedAt).toISOString()),
                key: "updatedAt",
              },
              {
                label: "",
                class: "right",
                render: (p) =>
                  h(
                    "a",
                    {
                      class: "btn sm primary",
                      href: `#/project/${p.id}?owner=${encodeURIComponent(l.id)}`,
                    },
                    "Open as trainer",
                  ),
              },
            ],
            projects,
            { dense: true, empty: empty("This learner has no projects") },
          ),
          { flat: true },
        ),
      );
    } catch (e) {
      mount(detail, callout("bad", describeError(e)));
    }
  };
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Learners",
      "Open any learner's project to see the same canvas they see, watch changes live, and apply the reference fix on lab projects.",
    ),
    card(
      null,
      table(
        [
          { label: "Learner", render: (l) => h("b", null, l.id), key: "id" },
          { label: "Projects", key: "projects" },
          {
            label: "Labs solved",
            render: (l) =>
              h(
                "div",
                { style: { minWidth: "140px" } },
                h(
                  "div",
                  { class: "progress good" },
                  h("i", { style: { width: `${l.total ? (l.completed / l.total) * 100 : 0}%` } }),
                ),
                h("span", { class: "small muted" }, `${l.completed} of ${l.total}`),
              ),
            sort: (l) => l.completed,
          },
          { label: "Storage", render: (l) => `${l.storageMb} MB`, key: "storageMb" },
          {
            label: "",
            class: "right",
            sortable: false,
            render: (l) =>
              h(
                "button",
                { class: "btn sm", type: "button", onclick: () => open(l) },
                "Show projects",
              ),
          },
        ],
        learners,
        { empty: empty("No learners have saved work yet") },
      ),
      { flat: true },
    ),
    detail,
  );
}

// ---------------------------------------------------------------- authoring
const CHECK_FIELDS = {
  reachable: [
    ["from", "From device"],
    ["to", "To address", "text"],
    ["count", "Pings", "number"],
  ],
  "tcp-open": [
    ["from", "From device"],
    ["to", "To address", "text"],
    ["port", "Port", "number"],
    ["http", "Must answer HTTP", "bool"],
    ["status", "Expected HTTP status", "number"],
  ],
  "tcp-blocked": [
    ["from", "From device"],
    ["to", "To address", "text"],
    ["port", "Port", "number"],
  ],
  "dns-resolves": [
    ["from", "From device"],
    ["name", "Name", "text"],
    ["address", "Expected address", "text"],
  ],
  "path-via": [
    ["from", "From device"],
    ["to", "To address", "text"],
    ["via", "Must pass through", "text"],
    ["avoid", "Must avoid", "text"],
  ],
  "fhrp-active": [
    ["device", "Device"],
    ["group", "Group", "number"],
  ],
  "reachable-after-failure": [
    ["from", "From device"],
    ["to", "To address", "text"],
    ["failDevice", "Fail device", "text"],
    ["failLink", "Fail cable", "text"],
  ],
  "config-contains": [
    ["device", "Device"],
    ["text", "Text to find", "text"],
    ["regex", "Or regular expression", "text"],
    ["absent", "Must be absent", "bool"],
  ],
  route: [
    ["device", "Device"],
    ["prefix", "Prefix", "text"],
    ["code", "Route code", "text"],
    ["via", "Next hop", "text"],
    ["metric", "Metric", "number"],
  ],
  interface: [
    ["device", "Device"],
    ["ifc", "Interface", "text"],
    ["ip", "IP address", "text"],
    ["len", "Prefix length", "number"],
    ["up", "Must be up", "bool"],
  ],
  "access-vlan": [
    ["device", "Device"],
    ["ifc", "Interface", "text"],
    ["vlan", "VLAN", "number"],
  ],
  "trunk-allows": [
    ["device", "Device"],
    ["ifc", "Interface", "text"],
    ["vlan", "VLAN", "number"],
  ],
  "ospf-neighbors": [
    ["device", "Device"],
    ["min", "At least this many FULL", "number"],
    ["neighbor", "Specific neighbour", "text"],
  ],
  "stp-root": [
    ["device", "Device"],
    ["vlan", "VLAN", "number"],
  ],
  "stp-blocking": [
    ["min", "At least this many blocked ports", "number"],
    ["vlan", "VLAN", "number"],
  ],
  "no-l2-loop": [],
  "dhcp-bound": [["host", "Host"]],
  "nat-active": [
    ["device", "Device"],
    ["min", "At least this many translations", "number"],
  ],
  "acl-applied": [
    ["device", "Device"],
    ["ifc", "Interface", "text"],
    ["acl", "ACL name", "text"],
    ["dir", "Direction (in or out)", "text"],
  ],
  "port-security": [
    ["device", "Device"],
    ["ifc", "Interface", "text"],
    ["maxAllowed", "Maximum MACs", "number"],
    ["violation", "Violation mode", "text"],
  ],
  "no-duplicate-ip": [],
  "subnet-plan": [],
};

export async function authoringPage({ id }) {
  const cat = await catalogue();
  const page = h("div", { class: "page stack" });
  const listBox = h("div");
  const editorBox = h("div");
  const state = { def: blankDef(cat) };

  function blankDef(c) {
    return {
      title: "",
      briefing: "",
      level: "beginner",
      minutes: 20,
      topics: [],
      template: c.templates.find((t) => t.id !== "blank")?.id,
      faults: [],
      objectives: [],
      hints: ["", ""],
      solution: [],
    };
  }

  async function loadList() {
    mount(listBox, h("p", { class: "muted" }, "Loading…"));
    try {
      const { scenarios } = await get("/authoring/scenarios");
      mount(
        listBox,
        card(
          "Your scenarios",
          scenarios.length
            ? table(
                [
                  {
                    label: "Title",
                    render: (s) =>
                      h(
                        "div",
                        null,
                        h("b", null, s.title),
                        h("div", { class: "muted small" }, s.id),
                      ),
                  },
                  { label: "Level", render: (s) => levelBadge(s.level) },
                  { label: "Objectives", key: "objectives" },
                  { label: "Author", key: "author" },
                  { label: "Saved", render: (s) => fmt.ago(new Date(s.createdAt).toISOString()) },
                  {
                    label: "",
                    class: "right nowrap",
                    render: (s) =>
                      h(
                        "div",
                        { class: "btn-row", style: { justifyContent: "flex-end" } },
                        h(
                          "button",
                          { class: "btn sm", type: "button", onclick: () => edit(s.id) },
                          "Copy into editor",
                        ),
                        h("a", { class: "btn sm", href: `#/labs/${s.id}` }, "Preview"),
                        h(
                          "button",
                          { class: "btn sm danger", type: "button", onclick: () => remove(s) },
                          "Delete",
                        ),
                      ),
                  },
                ],
                scenarios,
                { dense: true },
              )
            : h(
                "p",
                { class: "muted" },
                "You have not published a scenario yet. Fill in the form below, verify it, then publish.",
              ),
          { flat: scenarios.length > 0 },
        ),
      );
    } catch (e) {
      mount(listBox, callout("bad", describeError(e)));
    }
  }

  async function remove(s) {
    if (
      !(await confirmDialog(
        "Delete scenario",
        `Delete "${s.title}"? Learners lose access to it. Their finished work stays.`,
        { confirmLabel: "Delete", danger: true },
      ))
    )
      return;
    if (
      (await attempt(() => del(`/authoring/scenarios/${encodeURIComponent(s.id)}`), {
        ok: "Scenario deleted",
      })) !== undefined
    )
      loadList();
  }

  async function edit(sid) {
    const r = await attempt(() => get(`/authoring/scenarios/${encodeURIComponent(sid)}`));
    if (!r) return;
    state.def = JSON.parse(JSON.stringify(r.def));
    state.def.topics = state.def.topics || [];
    toast("Loaded into the editor. Publishing saves a new scenario; the original stays.");
    drawEditor();
    editorBox.scrollIntoView({ behavior: "smooth" });
  }

  // ---------------------------------------------------------------- editor
  function drawEditor() {
    const d = state.def;
    const title = field("Title", {
      value: d.title,
      placeholder: "Why can the finance VLAN not reach the printer?",
    });
    const brief = field("Briefing shown to learners", {
      type: "textarea",
      rows: 4,
      value: d.briefing,
      hint: "20 to 2000 characters. Describe the symptom, not the cause.",
    });
    const level = field("Level", {
      type: "select",
      value: d.level,
      options: ["beginner", "intermediate", "advanced"],
    });
    const minutes = field("Minutes", { type: "number", value: d.minutes, min: 5, max: 240 });
    const topics = field("Topics", {
      value: d.topics.join(", "),
      hint: "Comma separated, up to 8",
    });
    const template = field("Starting network", {
      type: "select",
      value: d.template || "",
      options: cat.templates.filter((t) => t.id !== "blank").map((t) => [t.id, t.title]),
    });
    title.input.addEventListener("input", () => {
      d.title = title.get();
    });
    brief.input.addEventListener("input", () => {
      d.briefing = brief.get();
    });
    level.input.addEventListener("change", () => {
      d.level = level.get();
    });
    minutes.input.addEventListener("input", () => {
      d.minutes = minutes.get();
    });
    topics.input.addEventListener("input", () => {
      d.topics = topics
        .get()
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
    });
    template.input.addEventListener("change", () => {
      d.template = template.get();
      delete d.topology;
    });

    const result = h("div");
    const sections = h(
      "div",
      { class: "stack" },
      card(
        "The basics",
        h(
          "div",
          { class: "stack" },
          title.node,
          brief.node,
          h("div", { class: "form-grid" }, level.node, minutes.node, topics.node),
          template.node,
          d.topology
            ? callout(
                "",
                "This scenario uses an imported topology instead of a template. Choosing a template above replaces it.",
              )
            : null,
        ),
      ),
      faultsSection(d),
      objectivesSection(d),
      hintsSection(d),
      solutionSection(d),
      card(
        "Check and publish",
        h(
          "div",
          { class: "stack" },
          h(
            "p",
            { class: "muted" },
            "Verifying builds the broken lab, marks it (it must fail), applies your reference solution on a copy, and marks again (it must pass). Publishing runs the same verification first.",
          ),
          h(
            "div",
            { class: "btn-row" },
            h("button", { class: "btn", type: "button", onclick: () => verify(result) }, "Verify"),
            h(
              "button",
              { class: "btn primary", type: "button", onclick: () => publish(result) },
              "Verify and publish",
            ),
            h("button", { class: "btn", type: "button", onclick: showJson }, "View or paste JSON"),
            h(
              "button",
              { class: "btn", type: "button", onclick: importTopology },
              "Use one of my projects as the network",
            ),
          ),
          result,
        ),
      ),
    );
    mount(editorBox, h("h2", { style: { margin: "6px 0 12px" } }, "Scenario editor"), sections);
  }

  function faultsSection(d) {
    const box = h("div", { class: "stack" });
    const draw = () =>
      mount(
        box,
        d.faults.length
          ? d.faults.map((f, i) => {
              const spec = cat.faults.find((x) => x.id === f.type);
              const type = field("Fault", {
                type: "select",
                value: f.type,
                options: cat.faults.map((x) => [x.id, x.title || x.id]),
              });
              type.input.addEventListener("change", () => {
                d.faults[i] = { type: type.get() };
                draw();
              });
              return h(
                "div",
                { class: "card" },
                h(
                  "div",
                  { class: "card-b stack" },
                  h(
                    "div",
                    { class: "row", style: { alignItems: "end" } },
                    h("div", { class: "grow" }, type.node),
                    h(
                      "button",
                      {
                        class: "btn ghost sm",
                        type: "button",
                        onclick: () => {
                          d.faults.splice(i, 1);
                          draw();
                        },
                      },
                      "Remove",
                    ),
                  ),
                  h(
                    "div",
                    { class: "form-grid" },
                    (spec?.params || []).map((p) => {
                      const fld = field(p, { value: f[p] ?? "" });
                      fld.input.addEventListener("input", () => {
                        const v = fld.get();
                        f[p] =
                          ["len", "vlan", "hello", "pct", "area", "mtu"].includes(p) && v !== ""
                            ? Number(v)
                            : v;
                      });
                      return fld.node;
                    }),
                  ),
                ),
              );
            })
          : [
              h(
                "p",
                { class: "muted" },
                "No faults yet. A scenario needs something broken, or every objective will already pass.",
              ),
            ],
      );
    draw();
    return card(
      "What is broken",
      h(
        "div",
        { class: "stack" },
        box,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              onclick: () => {
                d.faults.push({ type: cat.faults[0].id });
                draw();
              },
            },
            "Add a fault",
          ),
        ),
      ),
    );
  }

  function objectivesSection(d) {
    const box = h("div", { class: "stack" });
    const draw = () =>
      mount(
        box,
        d.objectives.length
          ? d.objectives.map((o, i) => objectiveCard(d, o, i, draw))
          : [
              h(
                "p",
                { class: "muted" },
                "Add at least one objective. Each is a real check run against the learner's network.",
              ),
            ],
      );
    draw();
    return card(
      "What learners must achieve",
      h(
        "div",
        { class: "stack" },
        box,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              onclick: () => {
                d.objectives.push({
                  id: `o${d.objectives.length + 1}`,
                  title: "",
                  type: "reachable",
                  points: 1,
                });
                draw();
              },
            },
            "Add an objective",
          ),
        ),
      ),
    );
  }

  function objectiveCard(d, o, i, redraw) {
    const title = field("Objective shown to the learner", { value: o.title });
    title.input.addEventListener("input", () => {
      o.title = title.get();
    });
    const type = field("Check", { type: "select", value: o.type, options: cat.checkTypes });
    type.input.addEventListener("change", () => {
      d.objectives[i] = { id: o.id, title: o.title, points: o.points, type: type.get() };
      redraw();
    });
    const points = field("Points", { type: "number", value: o.points ?? 1, min: 1, max: 20 });
    points.input.addEventListener("input", () => {
      o.points = points.get() || 1;
    });
    const fields = (CHECK_FIELDS[o.type] || []).map(([key, label, kind]) => {
      if (kind === "bool") {
        const f = field(label, { type: "checkbox", value: o[key] });
        f.input.addEventListener("change", () => {
          if (f.get()) o[key] = true;
          else delete o[key];
        });
        return f.node;
      }
      const isDevice = !kind;
      const f = isDevice
        ? field(label, { value: o[key] ?? "", placeholder: "device id, e.g. PC1" })
        : field(label, { type: kind === "number" ? "number" : "text", value: o[key] ?? "" });
      f.input.addEventListener("input", () => {
        const v = f.get();
        if (v === "" || v === null) delete o[key];
        else o[key] = v;
      });
      return f.node;
    });
    const extra = field("Extra parameters (JSON, optional)", {
      type: "textarea",
      rows: 2,
      value: "",
      placeholder: '{"expect": false}',
    });
    extra.input.addEventListener("change", () => {
      try {
        const x = extra.get().trim() ? JSON.parse(extra.get()) : {};
        Object.assign(o, x);
        extra.input.style.borderColor = "";
      } catch {
        extra.input.style.borderColor = "var(--down)";
        toast("Extra parameters must be valid JSON.", "err");
      }
    });
    return h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card-b stack" },
        h(
          "div",
          { class: "row", style: { alignItems: "end" } },
          h("div", { class: "grow" }, title.node),
          h("div", { style: { width: "90px" } }, points.node),
          h(
            "button",
            {
              class: "btn ghost sm",
              type: "button",
              onclick: () => {
                d.objectives.splice(i, 1);
                redraw();
              },
            },
            "Remove",
          ),
        ),
        type.node,
        fields.length
          ? h("div", { class: "form-grid" }, fields)
          : h(
              "p",
              { class: "hint" },
              o.type === "subnet-plan"
                ? 'Provide the entries for this check in the JSON box, for example {"entries": [...]}.'
                : "This check needs no parameters.",
            ),
        extra.node,
      ),
    );
  }

  function hintsSection(d) {
    const box = h("div", { class: "stack", style: { gap: "8px" } });
    const draw = () =>
      mount(
        box,
        d.hints.map((x, i) => {
          const f = field(`Hint ${i + 1}`, {
            value: x,
            hint:
              i === 0 ? "Start vague, get more specific. Each hint costs the learner points." : "",
          });
          f.input.addEventListener("input", () => {
            d.hints[i] = f.get();
          });
          return h(
            "div",
            { class: "row", style: { alignItems: "end" } },
            h("div", { class: "grow" }, f.node),
            d.hints.length > 2
              ? h(
                  "button",
                  {
                    class: "btn ghost sm",
                    type: "button",
                    onclick: () => {
                      d.hints.splice(i, 1);
                      draw();
                    },
                  },
                  "Remove",
                )
              : null,
          );
        }),
      );
    draw();
    return card(
      "Hints (2 to 8)",
      h(
        "div",
        { class: "stack" },
        box,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              disabled: d.hints.length >= 8,
              onclick: () => {
                d.hints.push("");
                drawEditor();
              },
            },
            "Add a hint",
          ),
        ),
      ),
    );
  }

  function solutionSection(d) {
    const box = h("div", { class: "stack" });
    const draw = () =>
      mount(
        box,
        d.solution.length
          ? d.solution.map((s, i) => {
              const dev = field("Device", { value: s.device });
              dev.input.addEventListener("input", () => {
                s.device = dev.get();
              });
              const kind = s.config !== undefined ? "config" : "shell";
              const mode = field("Written as", {
                type: "select",
                value: kind,
                options: [
                  ["shell", "Host shell commands"],
                  ["config", "Router or switch configuration"],
                ],
              });
              const text = field(kind === "config" ? "Configuration" : "Commands, one per line", {
                type: "textarea",
                rows: 4,
                value: kind === "config" ? s.config : (s.shell || []).join("\n"),
              });
              text.input.addEventListener("input", () => {
                if (mode.get() === "config") {
                  s.config = text.get();
                  delete s.shell;
                } else {
                  s.shell = text.get().split("\n").filter(Boolean);
                  delete s.config;
                }
              });
              mode.input.addEventListener("change", () => {
                const v = text.get();
                if (mode.get() === "config") {
                  s.config = v;
                  delete s.shell;
                } else {
                  s.shell = v.split("\n").filter(Boolean);
                  delete s.config;
                }
                draw();
              });
              return h(
                "div",
                { class: "card" },
                h(
                  "div",
                  { class: "card-b stack" },
                  h(
                    "div",
                    { class: "row", style: { alignItems: "end" } },
                    h("div", { class: "grow" }, dev.node),
                    h("div", { class: "grow" }, mode.node),
                    h(
                      "button",
                      {
                        class: "btn ghost sm",
                        type: "button",
                        onclick: () => {
                          d.solution.splice(i, 1);
                          draw();
                        },
                      },
                      "Remove",
                    ),
                  ),
                  text.node,
                ),
              );
            })
          : [
              h(
                "p",
                { class: "muted" },
                "The reference solution is what the verify step applies to prove the scenario can be solved. Learners never see it; trainers can.",
              ),
            ],
      );
    draw();
    return card(
      "Reference solution",
      h(
        "div",
        { class: "stack" },
        box,
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn sm",
              type: "button",
              onclick: () => {
                d.solution.push({ device: "", shell: [] });
                draw();
              },
            },
            "Add a step",
          ),
        ),
      ),
    );
  }

  // ---------------------------------------------------------------- verify, publish, JSON
  function cleaned() {
    const d = JSON.parse(JSON.stringify(state.def));
    d.hints = d.hints.map((x) => x.trim()).filter(Boolean);
    d.objectives = d.objectives.map((o, i) => ({ ...o, id: o.id || `o${i + 1}` }));
    if (d.topology) delete d.template;
    else delete d.topology;
    return d;
  }

  function verificationView(v) {
    return h(
      "div",
      { class: "stack" },
      callout(
        "good",
        h("b", null, "Verified. "),
        `Broken lab scores ${v.before.score} of ${v.before.max}. With the reference solution it scores ${v.after.score} of ${v.after.max}.`,
      ),
      v.faults.length
        ? h(
            "div",
            null,
            h("h4", null, "Symptoms learners will see"),
            v.faults.map((f) => h("div", { class: "small" }, `${f.type}: ${f.symptom}`)),
          )
        : null,
      h(
        "div",
        { class: "row wrap" },
        v.checkTypesUsed.map((t) => badge(t, "info")),
      ),
    );
  }

  function failureView(e) {
    const details = e instanceof ApiError ? e.details : null;
    return callout(
      "bad",
      h("b", null, "Not ready. "),
      e.message,
      details
        ? h(
            "pre",
            {
              class: "mono small",
              style: { marginTop: "8px", maxHeight: "180px", overflow: "auto" },
            },
            JSON.stringify(details, null, 2),
          )
        : null,
    );
  }

  async function verify(out) {
    mount(out, h("p", { class: "muted" }, "Verifying on copies of the lab…"));
    try {
      mount(out, verificationView(await post("/authoring/verify", { def: cleaned() })));
    } catch (e) {
      mount(
        out,
        e.status === 429
          ? callout("warn", "Verification is rate limited. Wait a few seconds and try again.")
          : failureView(e),
      );
    }
  }

  async function publish(out) {
    mount(out, h("p", { class: "muted" }, "Verifying, then publishing…"));
    try {
      const r = await post("/authoring/scenarios", { def: cleaned() });
      mount(
        out,
        h(
          "div",
          { class: "stack" },
          verificationView(r.verification),
          callout(
            "good",
            h("b", null, "Published. "),
            `Learners can find it in the lab library as ${r.id}. `,
            h("a", { href: `#/labs/${r.id}` }, "Open it"),
          ),
        ),
      );
      loadList();
    } catch (e) {
      mount(
        out,
        e.status === 429
          ? callout("warn", "Publishing is rate limited. Wait a few seconds and try again.")
          : failureView(e),
      );
    }
  }

  function showJson() {
    const text = field("Scenario definition", {
      type: "textarea",
      rows: 18,
      value: JSON.stringify(cleaned(), null, 2),
    });
    text.input.style.minHeight = "320px";
    dialog({
      title: "Scenario JSON",
      wide: true,
      content: h(
        "div",
        { class: "stack" },
        text.node,
        h("p", { class: "hint" }, "Edit or paste a definition, then load it into the editor."),
      ),
      buttons: [
        {
          label: "Copy",
          onClick: () => {
            copyText(text.get());
            return false;
          },
        },
        { label: "Close" },
        {
          label: "Load into editor",
          kind: "primary",
          onClick: () => {
            try {
              state.def = JSON.parse(text.get());
              state.def.topics = state.def.topics || [];
              state.def.hints = state.def.hints || ["", ""];
              drawEditor();
            } catch {
              toast("That is not valid JSON.", "err");
              return false;
            }
          },
        },
      ],
    });
  }

  async function importTopology() {
    const { projects } = await get("/projects");
    const free = projects.filter((p) => !p.scenario);
    if (!free.length) {
      toast("You have no plain projects to use. Build the network in a project first.", "err");
      return;
    }
    const sel = field("Project", { type: "select", options: free.map((p) => [p.id, p.name]) });
    dialog({
      title: "Use a project as the starting network",
      content: h(
        "div",
        { class: "stack" },
        sel.node,
        h(
          "p",
          { class: "hint" },
          "The project is copied into the scenario as it is now. Later edits to the project do not change the scenario.",
        ),
      ),
      buttons: [
        { label: "Cancel" },
        {
          label: "Use it",
          kind: "primary",
          onClick: async () => {
            const r = await attempt(() => get(`/projects/${sel.get()}/export`));
            if (!r) return false;
            state.def.topology = r.topology;
            delete state.def.template;
            drawEditor();
          },
        },
      ],
    });
  }

  page.append(
    pageHead(
      "Scenario authoring",
      "Build a troubleshooting lab: choose a network, break it, say what success looks like, and prove it can be solved before learners see it.",
    ),
    listBox,
    editorBox,
  );
  drawEditor();
  loadList();
  if (id) edit(id);
  return page;
}

// ---------------------------------------------------------------- exam administration
export async function examAdminPage() {
  const cat = await catalogue();
  const page = h("div", { class: "page stack" });
  const listBox = h("div");
  const detail = h("div");

  async function loadList() {
    const { exams } = await get("/exams");
    mount(
      listBox,
      card(
        "Exams",
        table(
          [
            {
              label: "Exam",
              render: (e) =>
                h("div", null, h("b", null, e.title), h("div", { class: "muted small" }, e.id)),
            },
            { label: "Time", render: (e) => `${e.minutes} min` },
            { label: "Labs", key: "scenarios" },
            { label: "Pass mark", render: (e) => `${e.passMarkPct}%` },
            { label: "Author", key: "author" },
            {
              label: "",
              class: "right",
              render: (e) =>
                h(
                  "button",
                  { class: "btn sm primary", type: "button", onclick: () => results(e) },
                  "Results",
                ),
            },
          ],
          exams,
          { dense: true, empty: empty("No exams yet", "Create one below.") },
        ),
        { flat: exams.length > 0 },
      ),
    );
  }

  async function results(e) {
    mount(detail, h("p", { class: "muted" }, "Loading results…"));
    try {
      const g = await get(`/exams/${encodeURIComponent(e.id)}/results`);
      const done = g.rows.filter((r) => r.result);
      mount(
        detail,
        card(
          `Results: ${g.exam.title}`,
          h(
            "div",
            { class: "stack" },
            h(
              "div",
              { class: "cols c3" },
              stat(g.rows.length, "learners started"),
              stat(done.length, "submitted"),
              stat(
                done.length
                  ? `${Math.round((done.filter((r) => r.result.passed).length / done.length) * 100)}%`
                  : "–",
                "pass rate",
              ),
            ),
            h(
              "div",
              { class: "btn-row" },
              h(
                "button",
                {
                  class: "btn sm",
                  type: "button",
                  onclick: async () => {
                    const res = await attempt(() =>
                      api(`/exams/${encodeURIComponent(e.id)}/results?format=csv`, { raw: true }),
                    );
                    if (res) download(`${e.id}-results.csv`, await res.blob(), "text/csv");
                  },
                },
                "Download gradebook (CSV)",
              ),
            ),
            table(
              [
                { label: "Learner", key: "learner" },
                {
                  label: "Status",
                  render: (r) => badge(r.status, r.status === "submitted" ? "up" : "warn"),
                },
                {
                  label: "Score",
                  render: (r) =>
                    r.result ? `${r.result.score} of ${r.result.max} (${r.result.percent}%)` : "–",
                  sort: (r) => r.result?.percent ?? -1,
                },
                {
                  label: "Result",
                  render: (r) =>
                    r.result
                      ? badge(r.result.passed ? "pass" : "fail", r.result.passed ? "up" : "down")
                      : "",
                },
                { label: "Minutes", render: (r) => r.minutesUsed ?? "" },
                { label: "Ended by", render: (r) => r.how || "" },
                {
                  label: "Labs solved",
                  render: (r) =>
                    r.result
                      ? `${r.result.scenarios.filter((s) => s.solved).length} of ${r.result.scenarios.length}`
                      : "",
                },
                {
                  label: "",
                  class: "right",
                  render: (r) =>
                    h(
                      "button",
                      {
                        class: "btn sm danger",
                        type: "button",
                        onclick: async () => {
                          if (
                            !(await confirmDialog(
                              "Reset attempt",
                              `Delete ${r.learner}'s attempt and exam labs so they can sit it again?`,
                              { confirmLabel: "Reset", danger: true },
                            ))
                          )
                            return;
                          if (
                            (await attempt(
                              () =>
                                del(
                                  `/exams/${encodeURIComponent(e.id)}/attempts/${encodeURIComponent(r.learner)}`,
                                ),
                              { ok: "Attempt reset" },
                            )) !== undefined
                          )
                            results(e);
                        },
                      },
                      "Reset",
                    ),
                },
              ],
              g.rows,
              { dense: true, empty: empty("Nobody has started this exam") },
            ),
          ),
        ),
      );
    } catch (err) {
      mount(detail, callout("bad", describeError(err)));
    }
  }

  function createForm() {
    const title = field("Exam title", { placeholder: "Routing fundamentals practical" });
    const minutes = field("Minutes allowed", { type: "number", value: 60, min: 5, max: 480 });
    const pass = field("Pass mark (%)", { type: "number", value: 50, min: 0, max: 100 });
    const assigned = field("Assign to learners", {
      placeholder: "Leave blank for everyone, or list ids separated by commas",
    });
    const instructions = field("Instructions shown before the exam", { type: "textarea", rows: 3 });
    const chosen = new Set();
    const picker = h(
      "div",
      {
        style: {
          maxHeight: "220px",
          overflow: "auto",
          border: "1px solid var(--line)",
          borderRadius: "6px",
          padding: "6px 10px",
        },
      },
      cat.scenarios.map((s) => {
        const cb = field(`${s.title} (${s.level}, ${s.points} pts)`, { type: "checkbox" });
        cb.input.addEventListener("change", () => {
          if (cb.get()) chosen.add(s.id);
          else chosen.delete(s.id);
        });
        return h("div", null, cb.node);
      }),
    );
    return card(
      "Create an exam",
      h(
        "div",
        { class: "stack" },
        title.node,
        h("div", { class: "form-grid" }, minutes.node, pass.node),
        assigned.node,
        instructions.node,
        h("div", null, h("h4", null, "Choose 1 to 8 labs"), picker),
        h(
          "div",
          { class: "btn-row" },
          h(
            "button",
            {
              class: "btn primary",
              type: "button",
              onclick: async () => {
                const body = {
                  title: title.get(),
                  scenarios: [...chosen],
                  minutes: minutes.get(),
                  passMarkPct: pass.get() ?? 50,
                  instructions: instructions.get(),
                };
                const list = assigned
                  .get()
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean);
                if (list.length) body.assignedTo = list;
                const r = await attempt(() => post("/authoring/exams", body), {
                  ok: "Exam created",
                });
                if (r) loadList();
              },
            },
            "Create exam",
          ),
        ),
      ),
    );
  }

  page.append(
    pageHead(
      "Exam administration",
      "Exams give each learner a private broken lab per scenario, one attempt, a deadline, and automatic marking.",
    ),
    listBox,
    detail,
    createForm(),
  );
  loadList();
  return page;
}

// ---------------------------------------------------------------- audit log
export async function auditPage() {
  const page = h("div", { class: "page stack" });
  const out = h("div");
  const actor = field("Actor", { placeholder: "learner or trainer id" });
  const action = field("Action", { placeholder: "e.g. project.fault, exam.submit" });
  const limit = field("Entries", {
    type: "select",
    value: "100",
    options: ["50", "100", "250", "500"],
  });
  const load = async () => {
    mount(out, h("p", { class: "muted" }, "Loading…"));
    try {
      const q = new URLSearchParams({ limit: limit.get() });
      if (actor.get().trim()) q.set("actor", actor.get().trim());
      if (action.get().trim()) q.set("action", action.get().trim());
      const r = await get(`/admin/audit?${q}`);
      mount(
        out,
        h(
          "div",
          { class: "stack" },
          r.chainValid.ok
            ? callout(
                "good",
                h("b", null, "The hash chain is intact. "),
                `${r.chainValid.entries} entries verify, so nothing was edited or removed.`,
              )
            : callout(
                "bad",
                h("b", null, "The hash chain is broken. "),
                JSON.stringify(r.chainValid),
              ),
          table(
            [
              { label: "#", key: "seq" },
              { label: "Time", render: (e) => fmt.time(e.ts), key: "ts" },
              { label: "Actor", key: "actor" },
              { label: "Action", render: (e) => badge(e.action) },
              { label: "Reference", render: (e) => h("code", null, e.ref || "") },
              {
                label: "Detail",
                render: (e) =>
                  h(
                    "span",
                    { class: "small mono" },
                    e.detail && Object.keys(e.detail).length ? JSON.stringify(e.detail) : "",
                  ),
              },
              {
                label: "Hash",
                render: (e) =>
                  h("code", { class: "small muted", title: e.hash }, e.hash.slice(0, 10)),
              },
            ],
            [...r.entries].reverse(),
            { dense: true, empty: empty("No entries match") },
          ),
        ),
      );
    } catch (e) {
      mount(out, callout("bad", describeError(e)));
    }
  };
  for (const f of [actor, action])
    f.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") load();
    });
  page.append(
    pageHead("Audit log", "Every sensitive action is recorded in a tamper-evident chain."),
    h(
      "div",
      { class: "row", style: { alignItems: "end" } },
      h("div", null, actor.node),
      h("div", null, action.node),
      h("div", null, limit.node),
      h("button", { class: "btn primary", type: "button", onclick: load }, "Search"),
    ),
    out,
  );
  load();
  return page;
}

// ---------------------------------------------------------------- compliance baseline
export async function baselinePage() {
  const { rules } = await get("/compliance/baseline");
  const bySeverity = rules.reduce((acc, r) => {
    acc[r.severity] = (acc[r.severity] || 0) + 1;
    return acc;
  }, {});
  const fixable = rules.filter((r) => r.autoFix).length;
  const kind = (s) => (s === "error" ? "bad" : s === "warn" ? "warn" : "info");
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Compliance baseline",
      "The rules every device is checked against when a learner runs the Compliance analysis. They are fixed on the service; this screen shows what learners are held to.",
    ),
    h(
      "div",
      { class: "cols c3" },
      stat(rules.length, "rules"),
      stat(fixable, "can be fixed automatically"),
      stat(rules.length - fixable, "need a person"),
    ),
    h(
      "div",
      { class: "row wrap" },
      ...Object.entries(bySeverity).map(([s, n]) => badge(`${n} ${s}`, kind(s))),
    ),
    card(
      null,
      table(
        [
          { label: "Rule", render: (r) => h("code", null, r.id), key: "id" },
          { label: "Requirement", key: "title" },
          {
            label: "Severity",
            render: (r) => badge(r.severity, kind(r.severity)),
            sort: (r) => ({ error: 0, warn: 1, info: 2 })[r.severity],
          },
          {
            label: "Automatic fix",
            render: (r) => (r.autoFix ? badge("yes", "up") : badge("no")),
            sort: (r) => (r.autoFix ? 0 : 1),
          },
        ],
        rules,
        { dense: true },
      ),
      { flat: true },
    ),
    callout(
      "",
      "Learners see the same list in the Analysis tab of any project, with the failing devices for each rule and a preview of the configuration that would fix them.",
    ),
  );
}
