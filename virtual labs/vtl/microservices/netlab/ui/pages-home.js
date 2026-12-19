// Dashboard, lab library, lab detail, templates and project list.
import {
  h,
  get,
  post,
  patch,
  del,
  navigate,
  attempt,
  toast,
  fmt,
  table,
  badge,
  card,
  stat,
  pageHead,
  empty,
  callout,
  field,
  dialog,
  confirmDialog,
  promptDialog,
  levelBadge,
  download,
  isStaff,
  session,
  kv,
  barList,
  mount,
} from "./kit.js";
import { thumbnail } from "./thumb.js";

const LEVELS = ["beginner", "intermediate", "advanced"];
let catalogueCache = null;
export async function catalogue() {
  if (!catalogueCache) catalogueCache = await get("/catalogue");
  return catalogueCache;
}

// ---------------------------------------------------------------- starting things
export async function startScenario(id, name) {
  const project = await attempt(() => post(`/scenarios/${id}/start`, name ? { name } : {}));
  if (project) navigate(`/project/${project.id}`);
}

export function newProjectDialog({ template = "", title = "New project" } = {}) {
  return catalogue().then((cat) => {
    const name = field("Project name", {
      value:
        template && template !== "blank"
          ? cat.templates.find((t) => t.id === template)?.title || ""
          : "My lab",
    });
    const tpl = field("Starting point", {
      type: "select",
      value: template || "blank",
      options: cat.templates.map((t) => [t.id, `${t.title} (${t.level})`]),
    });
    const note = h("p", { class: "hint" });
    const update = () => {
      const t = cat.templates.find((x) => x.id === tpl.get());
      note.textContent = t?.summary || "";
    };
    tpl.input.addEventListener("change", update);
    update();
    dialog({
      title,
      content: h("div", { class: "form-stack" }, name.node, tpl.node, note),
      buttons: [
        { label: "Cancel" },
        {
          label: "Create project",
          kind: "primary",
          onClick: async () => {
            const project = await attempt(() =>
              post("/projects", { name: name.get() || "My lab", template: tpl.get() }),
            );
            if (!project) return false;
            navigate(`/project/${project.id}`);
            return true;
          },
        },
      ],
    });
  });
}

// ---------------------------------------------------------------- dashboard
export async function homePage() {
  const [cat, progress, projects, exams, practice] = await Promise.all([
    catalogue(),
    get("/progress"),
    get("/projects"),
    get("/exams").catch(() => ({ exams: [] })),
    get("/practice/stats").catch(() => null),
  ]);
  const list = [...projects.projects].sort((a, b) => b.updatedAt - a.updatedAt);
  const last = list[0];
  const points = progress.scenarios.reduce((s, x) => s + (x.best?.score || 0), 0);
  const possible = progress.scenarios.reduce(
    (s, x) => s + (x.completed ? x.best?.max || x.points : 0),
    0,
  );
  const nextUp = LEVELS.flatMap((lv) =>
    progress.scenarios.filter((s) => s.level === lv && !s.completed),
  )[0];
  const openExams = exams.exams.filter(
    (e) => e.status === "not-started" || e.status === "in-progress",
  );

  const page = h("div", { class: "page stack" });
  page.append(
    pageHead(
      `Welcome back, ${session.me.name || session.me.id}`,
      `${progress.completed} of ${progress.total} troubleshooting labs solved`,
      [
        h(
          "button",
          { class: "btn primary", type: "button", onclick: () => newProjectDialog() },
          "New project",
        ),
      ],
    ),
  );

  const continueBody = h("div");
  if (last) {
    const holder = h(
      "div",
      { style: { minHeight: "150px" } },
      h("p", { class: "muted small" }, "Loading preview…"),
    );
    get(`/projects/${last.id}`)
      .then((p) => mount(holder, thumbnail(p.topology, { width: 320, height: 160 })))
      .catch(() => mount(holder, ""));
    continueBody.append(
      h(
        "div",
        { class: "row", style: { alignItems: "stretch", gap: "18px" } },
        h(
          "div",
          {
            style: {
              width: "320px",
              flex: "none",
              background: "var(--ground)",
              borderRadius: "6px",
            },
          },
          holder,
        ),
        h(
          "div",
          { class: "stack grow", style: { gap: "8px" } },
          h("h2", null, last.name),
          h(
            "div",
            { class: "muted" },
            last.scenario
              ? "Troubleshooting lab"
              : last.template
                ? `Template: ${last.template}`
                : "Custom topology",
          ),
          kv([
            ["Devices", last.summary?.devices],
            ["Cables", last.summary?.links],
            ["Cables down", last.summary?.linksDown || "0"],
            ["Last edited", fmt.ago(new Date(last.updatedAt).toISOString())],
          ]),
          h(
            "div",
            { class: "btn-row", style: { marginTop: "auto" } },
            h("a", { class: "btn primary", href: `#/project/${last.id}` }, "Open workspace"),
            h("a", { class: "btn", href: "#/projects" }, "All projects"),
          ),
        ),
      ),
    );
  } else {
    continueBody.append(
      empty(
        "No projects yet",
        "Pick a template or a troubleshooting lab to get your first network on the canvas.",
        h(
          "div",
          { class: "btn-row", style: { justifyContent: "center" } },
          h("a", { class: "btn primary", href: "#/templates" }, "Browse templates"),
          h("a", { class: "btn", href: "#/labs" }, "Browse labs"),
        ),
      ),
    );
  }
  page.append(card("Continue", continueBody));

  const stats = h(
    "div",
    { class: "cols c3" },
    stat(`${progress.completed}/${progress.total}`, "Labs solved"),
    stat(`${points}${possible ? ` / ${possible}` : ""}`, "Points on solved labs"),
    stat(
      practice ? `${practice.sessions}` : "–",
      practice && practice.max
        ? `Practice sessions, ${Math.round((practice.score / practice.max) * 100)}% correct`
        : "Practice sessions",
    ),
  );
  page.append(stats);

  const cols = h("div", { class: "cols" });
  if (nextUp) {
    cols.append(
      card(
        "Suggested next lab",
        h(
          "div",
          { class: "stack", style: { gap: "8px" } },
          h("h3", null, nextUp.title),
          h(
            "div",
            { class: "row wrap" },
            levelBadge(nextUp.level),
            badge(`${nextUp.points} points`),
            nextUp.attempts
              ? badge(`${nextUp.attempts} attempt${nextUp.attempts === 1 ? "" : "s"}`)
              : null,
          ),
          h(
            "div",
            { class: "btn-row" },
            h(
              "button",
              { class: "btn primary", type: "button", onclick: () => startScenario(nextUp.id) },
              nextUp.attempts ? "Try again" : "Start lab",
            ),
            h("a", { class: "btn", href: `#/labs/${nextUp.id}` }, "Read the brief"),
          ),
        ),
      ),
    );
  }
  cols.append(
    card(
      "Progress by level",
      barList(
        LEVELS.map((lv) => {
          const all = progress.scenarios.filter((s) => s.level === lv);
          return {
            label: lv,
            value: all.filter((s) => s.completed).length,
            kind: "",
            total: all.length,
          };
        }).map((x) => ({
          label: `${x.label} (${x.value} of ${x.total})`,
          value: x.total ? (x.value / x.total) * 100 : 0,
        })),
        { max: 100, unit: "%" },
      ),
    ),
  );
  if (openExams.length) {
    cols.append(
      card(
        "Exams waiting",
        h(
          "div",
          { class: "stack", style: { gap: "8px" } },
          openExams.map((e) =>
            h(
              "div",
              { class: "row" },
              h(
                "div",
                { class: "grow" },
                h("b", null, e.title),
                h("div", { class: "muted small" }, `${e.minutes} minutes, ${e.scenarios} labs`),
              ),
              h("a", { class: "btn sm", href: `#/exams/${e.id}` }, "Open"),
            ),
          ),
        ),
      ),
    );
  }
  page.append(cols);

  if (list.length > 1) {
    page.append(
      card(
        "Recent projects",
        table(
          [
            { label: "Project", render: (p) => h("a", { href: `#/project/${p.id}` }, p.name) },
            { label: "Devices", render: (p) => p.summary?.devices ?? "–" },
            { label: "Edited", render: (p) => fmt.ago(new Date(p.updatedAt).toISOString()) },
          ],
          list.slice(0, 5),
          { dense: true },
        ),
        { flat: true },
      ),
    );
  }
  return page;
}

// ---------------------------------------------------------------- lab library
export async function labsPage() {
  const [cat, progress] = await Promise.all([catalogue(), get("/progress")]);
  const byId = Object.fromEntries(progress.scenarios.map((s) => [s.id, s]));
  const allTopics = [...new Set(cat.scenarios.flatMap((s) => s.topics))].sort();
  const state = { level: "all", topic: "all", status: "all", text: "" };
  const grid = h("div", { class: "tile-grid" });

  const draw = () => {
    const q = state.text.trim().toLowerCase();
    const rows = cat.scenarios.filter((s) => {
      const p = byId[s.id];
      if (state.level !== "all" && s.level !== state.level) return false;
      if (state.topic !== "all" && !s.topics.includes(state.topic)) return false;
      if (state.status === "solved" && !p?.completed) return false;
      if (state.status === "todo" && p?.completed) return false;
      if (q && !`${s.title} ${s.topics.join(" ")} ${s.id}`.toLowerCase().includes(q)) return false;
      return true;
    });
    mount(
      grid,
      rows.length
        ? rows.map((s) => labTile(s, byId[s.id]))
        : empty("No labs match these filters", "Clear a filter to see more."),
    );
  };

  const search = field("Search", { type: "search", placeholder: "Title or topic" });
  search.input.addEventListener("input", () => {
    state.text = search.get();
    draw();
  });
  const level = field("Level", {
    type: "select",
    options: [["all", "All levels"], ...LEVELS.map((l) => [l, l])],
  });
  level.input.addEventListener("change", () => {
    state.level = level.get();
    draw();
  });
  const topic = field("Topic", {
    type: "select",
    options: [["all", "All topics"], ...allTopics.map((t) => [t, t])],
  });
  topic.input.addEventListener("change", () => {
    state.topic = topic.get();
    draw();
  });
  const status = field("Status", {
    type: "select",
    options: [
      ["all", "Any"],
      ["todo", "Not solved"],
      ["solved", "Solved"],
    ],
  });
  status.input.addEventListener("change", () => {
    state.status = status.get();
    draw();
  });

  draw();
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Lab library",
      `${cat.scenarios.length} troubleshooting labs. Each one starts a private copy of a broken network and grades what you fix.`,
    ),
    h("div", { class: "filters" }, search.node, level.node, topic.node, status.node),
    grid,
  );
}

function labTile(s, p) {
  const best = p?.best;
  return h(
    "article",
    { class: "tile" },
    h(
      "div",
      { class: "meta" },
      levelBadge(s.level),
      badge(`${s.minutes} min`),
      badge(`${s.points} pts`),
      s.custom ? badge("trainer made", "info") : null,
      p?.completed ? badge("solved", "up") : null,
    ),
    h("h3", null, h("a", { href: `#/labs/${s.id}` }, s.title)),
    h("div", { class: "muted small" }, s.topics.join(", ")),
    best
      ? h(
          "div",
          null,
          h(
            "div",
            { class: "progress good" },
            h("i", { style: { width: `${(best.score / best.max) * 100}%` } }),
          ),
          h(
            "div",
            { class: "small muted", style: { marginTop: "3px" } },
            `Best ${best.score} of ${best.max}, ${p.attempts} attempt${p.attempts === 1 ? "" : "s"}`,
          ),
        )
      : null,
    h(
      "div",
      { class: "foot" },
      h(
        "button",
        { class: "btn primary sm", type: "button", onclick: () => startScenario(s.id) },
        p?.attempts ? "Start again" : "Start lab",
      ),
      h("a", { class: "btn sm", href: `#/labs/${s.id}` }, "Details"),
    ),
  );
}

export async function labDetailPage({ id }) {
  const [s, progress] = await Promise.all([get(`/scenarios/${id}`), get("/progress")]);
  const p = progress.scenarios.find((x) => x.id === id);
  const page = h("div", { class: "page stack" });
  page.append(
    pageHead(s.title, `${s.minutes} minutes, built on the "${s.template}" template`, [
      h("a", { class: "btn", href: "#/labs" }, "Back to library"),
      h(
        "button",
        { class: "btn primary", type: "button", onclick: () => startScenario(s.id) },
        p?.attempts ? "Start a new attempt" : "Start lab",
      ),
    ]),
  );
  const left = h("div", { class: "stack" });
  left.append(
    card(
      "Brief",
      h(
        "div",
        null,
        h("p", null, s.briefing || "No briefing text for this lab."),
        h("div", { class: "row wrap" }, levelBadge(s.level), ...s.topics.map((t) => badge(t))),
      ),
    ),
  );
  left.append(
    card(
      "What you will be marked on",
      h(
        "div",
        null,
        s.objectives.map((o) =>
          h(
            "div",
            { class: "objective" },
            h("span", { class: "mark" }),
            h("div", { class: "grow" }, o.title),
            badge(`${o.points} pt${o.points === 1 ? "" : "s"}`),
          ),
        ),
      ),
      { flat: false },
    ),
  );
  if (s.hintCount)
    left.append(
      callout(
        "",
        `This lab has ${s.hintCount} hints. Each hint you reveal costs a share of your score, so try the show commands and ping first.`,
      ),
    );
  const right = h("div", { class: "stack" });
  right.append(
    card(
      "Your record",
      p
        ? kv([
            ["Attempts", p.attempts],
            ["Best score", p.best ? `${p.best.score} of ${p.best.max}` : "Not graded yet"],
            ["Last graded", p.best?.at ? fmt.ago(new Date(p.best.at).toISOString()) : null],
            ["Status", p.completed ? "Solved" : "Not solved"],
          ])
        : h("p", { class: "muted" }, "No attempts yet."),
    ),
  );
  if (p?.best?.project)
    right.append(
      h("a", { class: "btn", href: `#/project/${p.best.project}` }, "Open best attempt"),
    );
  if (isStaff() && s.solution) {
    right.append(
      card(
        "Trainer notes",
        h(
          "div",
          { class: "stack", style: { gap: "10px" } },
          h(
            "div",
            null,
            h("h4", null, "Fix, as commands"),
            ...s.solution.map((st) =>
              h(
                "div",
                null,
                h("b", null, st.device),
                h("pre", { class: "mono" }, (st.shell || st.cli || []).join("\n")),
              ),
            ),
          ),
          s.hints?.length
            ? h(
                "div",
                null,
                h("h4", null, "Hints in order"),
                h(
                  "ol",
                  { style: { margin: "4px 0 0", paddingLeft: "18px" } },
                  s.hints.map((x) => h("li", null, x)),
                ),
              )
            : null,
        ),
      ),
    );
  }
  page.append(h("div", { class: "split" }, right, left));
  return page;
}

// ---------------------------------------------------------------- templates
export async function templatesPage() {
  const cat = await catalogue();
  const grid = h(
    "div",
    { class: "tile-grid" },
    cat.templates.map((t) =>
      h(
        "article",
        { class: "tile" },
        h("div", { class: "meta" }, levelBadge(t.level)),
        h("h3", null, t.title),
        h("p", { class: "muted" }, t.summary),
        h("div", { class: "muted small" }, (t.topics || []).join(", ")),
        h(
          "div",
          { class: "foot" },
          h(
            "button",
            {
              class: "btn primary sm",
              type: "button",
              onclick: () => newProjectDialog({ template: t.id }),
            },
            "Use template",
          ),
        ),
      ),
    ),
  );
  return h(
    "div",
    { class: "page stack" },
    pageHead(
      "Templates",
      "Working networks to study, extend or break. Choose one to get your own editable copy.",
    ),
    grid,
  );
}

// ---------------------------------------------------------------- projects
export async function projectsPage() {
  const body = h("div");
  const draw = async () => {
    const { projects } = await get("/projects");
    const sorted = [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
    mount(
      body,
      card(
        null,
        table(
          [
            {
              label: "Name",
              key: "name",
              render: (p) =>
                h(
                  "div",
                  null,
                  h("a", { href: `#/project/${p.id}` }, h("b", null, p.name)),
                  p.scenario ? h("div", { class: "muted small" }, "Troubleshooting lab") : null,
                ),
            },
            {
              label: "Based on",
              render: (p) =>
                p.scenario
                  ? badge("lab", "info")
                  : p.template
                    ? badge(p.template)
                    : badge("custom"),
              sortable: false,
            },
            {
              label: "Devices",
              render: (p) => p.summary?.devices ?? "–",
              key: "devices",
              sort: (p) => p.summary?.devices || 0,
            },
            {
              label: "Cables",
              render: (p) =>
                `${p.summary?.links ?? "–"}${p.summary?.linksDown ? ` (${p.summary.linksDown} down)` : ""}`,
              sortable: false,
            },
            {
              label: "Edited",
              key: "updatedAt",
              render: (p) => fmt.ago(new Date(p.updatedAt).toISOString()),
            },
            {
              label: "",
              sortable: false,
              class: "right nowrap",
              render: (p) =>
                h(
                  "div",
                  { class: "btn-row", style: { justifyContent: "flex-end" } },
                  h("a", { class: "btn sm", href: `#/project/${p.id}` }, "Open"),
                  h(
                    "button",
                    { class: "btn sm", type: "button", onclick: () => renameProject(p, draw) },
                    "Rename",
                  ),
                  h(
                    "button",
                    { class: "btn sm", type: "button", onclick: () => cloneProject(p, draw) },
                    "Duplicate",
                  ),
                  h(
                    "button",
                    { class: "btn sm", type: "button", onclick: () => exportProject(p) },
                    "Export",
                  ),
                  h(
                    "button",
                    {
                      class: "btn sm danger",
                      type: "button",
                      onclick: () => deleteProject(p, draw),
                    },
                    "Delete",
                  ),
                ),
            },
          ],
          sorted,
          {
            empty: empty("No projects yet", "Create one from a template or import a project file."),
          },
        ),
        { flat: true },
      ),
    );
  };
  await draw();
  const fileInput = h("input", {
    type: "file",
    accept: ".json,application/json",
    hidden: true,
    onchange: (e) => importProject(e.target.files[0], draw),
  });
  return h(
    "div",
    { class: "page stack" },
    pageHead("My projects", "Everything you have built or started. Trainers can read these.", [
      fileInput,
      h(
        "button",
        { class: "btn", type: "button", onclick: () => fileInput.click() },
        "Import file",
      ),
      h(
        "button",
        { class: "btn primary", type: "button", onclick: () => newProjectDialog() },
        "New project",
      ),
    ]),
    body,
  );
}

async function renameProject(p, refresh) {
  const name = await promptDialog("Rename project", { label: "Project name", value: p.name });
  if (name === null || !name.trim() || name === p.name) return;
  if (await attempt(() => patch(`/projects/${p.id}`, { name: name.trim() }), { ok: "Renamed" }))
    refresh();
}

async function cloneProject(p, refresh) {
  const name = await promptDialog("Duplicate project", {
    label: "Name for the copy",
    value: `${p.name} (copy)`,
    confirmLabel: "Duplicate",
  });
  if (name === null) return;
  if (
    await attempt(() => post(`/projects/${p.id}/clone`, { name: name.trim() }), {
      ok: "Duplicated",
    })
  )
    refresh();
}

async function deleteProject(p, refresh) {
  if (
    !(await confirmDialog(
      "Delete project",
      `Delete "${p.name}"? Its snapshots and captures are removed too. This cannot be undone.`,
      { confirmLabel: "Delete project", danger: true },
    ))
  )
    return;
  if ((await attempt(() => del(`/projects/${p.id}`), { ok: "Project deleted" })) !== undefined)
    refresh();
}

async function exportProject(p) {
  const res = await attempt(() => get(`/projects/${p.id}/export`));
  if (res)
    download(
      `${p.name.replace(/[^\w.-]+/g, "_")}.netlab.json`,
      JSON.stringify(res, null, 2),
      "application/json",
    );
}

async function importProject(file, refresh) {
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    toast("That file is not valid JSON.", "err");
    return;
  }
  if (data.format !== "netlab-project" || !data.topology) {
    toast("This is not a NETLAB project export.", "err");
    return;
  }
  const created = await attempt(
    () =>
      post("/projects", {
        name: data.name || file.name.replace(/\.json$/, ""),
        topology: data.topology,
      }),
    { ok: "Project imported" },
  );
  if (created) refresh();
}
