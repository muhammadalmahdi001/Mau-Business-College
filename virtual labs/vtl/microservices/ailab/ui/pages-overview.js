// Overview: what is running, what the quota allows, and the shortest route from data to a trained model.
import {
  h,
  get,
  mount,
  fmt,
  badge,
  card,
  stat,
  pageHead,
  table,
  empty,
  callout,
  barList,
  isStaff,
  session,
  follow,
  kv,
} from "./kit.js";
import { capabilities, jobStatusBadge, JOB_LABEL, duration, TERMINAL, metricFmt } from "./forms.js";
import { barChart } from "./charts.js";

export async function overviewPage() {
  const [me, jobsRes, expRes, modelsRes, dsRes, history] = await Promise.all([
    get("/me"),
    get("/jobs?limit=12"),
    get("/experiments").catch(() => ({ experiments: [] })),
    get("/models"),
    get("/datasets"),
    get("/jobs?limit=150").catch(() => ({ jobs: [] })),
  ]);
  await capabilities();
  const jobs = jobsRes.jobs;
  const active = jobs.filter((j) => !TERMINAL.has(j.status));
  const page = h("div", { class: "page stack" });
  const activeBox = h("div");
  const unfollow = [];

  const drawActive = () => {
    const live = jobs.filter((j) => !TERMINAL.has(j.status));
    mount(
      activeBox,
      live.length
        ? table(
            [
              {
                label: "Job",
                render: (j) => h("a", { href: `#/jobs/${j.id}` }, JOB_LABEL[j.type] || j.type),
              },
              { label: "Status", render: (j) => jobStatusBadge(j.status) },
              {
                label: "Progress",
                render: (j) =>
                  h(
                    "div",
                    { class: "jobbar", style: { minWidth: "170px" } },
                    h(
                      "div",
                      { class: `meter ${j.status === "running" ? "run" : ""} grow` },
                      h("i", { style: { width: `${Math.round((j.progress || 0) * 100)}%` } }),
                    ),
                    h("span", { class: "small muted" }, `${Math.round((j.progress || 0) * 100)}%`),
                  ),
              },
              {
                label: "Doing",
                render: (j) =>
                  h(
                    "span",
                    { class: "small muted" },
                    j.message || (j.status === "queued" ? "waiting for a worker" : ""),
                  ),
              },
            ],
            live,
            { dense: true },
          )
        : h(
            "p",
            { class: "muted" },
            "Nothing is running. Start something from Train a model or Explore.",
          ),
    );
  };
  for (const j of active) {
    unfollow.push(
      follow(`job:${j.id}`, ({ type, data }) => {
        if (type === "progress") {
          j.progress = data.fraction;
          j.message = data.message;
          j.status = "running";
        } else if (type === "started") j.status = "running";
        else if (type === "done") {
          j.status = data.status;
          j.progress = 1;
        }
        drawActive();
      }),
    );
  }
  drawActive();

  const lim = me.limits;
  const st = me.storage;
  const c = me.counts;
  const meters = h(
    "div",
    { class: "stack", style: { gap: "10px" } },
    meter("Storage", `${fmt.bytes(st.usedBytes)} of ${fmt.bytes(st.quotaBytes)}`, st.percent),
    meter("Datasets", `${c.datasets} of ${lim.maxDatasets}`, (c.datasets / lim.maxDatasets) * 100),
    meter("Models", `${c.models} of ${lim.maxModels}`, (c.models / lim.maxModels) * 100),
    meter(
      "Experiments",
      `${c.experiments} of ${lim.maxExperiments}`,
      (c.experiments / lim.maxExperiments) * 100,
    ),
    meter(
      "Jobs running",
      `${c.activeJobs} of ${lim.maxRunning} workers`,
      (c.activeJobs / lim.maxRunning) * 100,
    ),
  );

  page.append(
    pageHead(
      `Hello, ${session.me.name || session.me.id}`,
      "Your workbench: data in, models out, everything tracked.",
      [
        h("a", { class: "btn", href: "#/datasets" }, "Add data"),
        h("a", { class: "btn primary", href: "#/train" }, "Train a model"),
      ],
    ),
  );

  const first = !dsRes.datasets.length;
  if (first) {
    page.append(
      card(
        "Start here",
        h(
          "div",
          { class: "stack" },
          h(
            "p",
            null,
            'AILAB trains models on tables of data. The quickest start is a generated dataset: pick "moons" or "credit", then train a random forest on it and watch the loss curves come in live.',
          ),
          h(
            "ol",
            { style: { margin: 0, paddingLeft: "20px" } },
            h("li", null, h("a", { href: "#/datasets" }, "Generate or upload a dataset")),
            h(
              "li",
              null,
              "Open it and read the profile: distributions, missing values, leakage warnings",
            ),
            h("li", null, h("a", { href: "#/train/train" }, "Train"), " a model and register it"),
            h("li", null, "Serve it from the model page and send it live predictions"),
          ),
        ),
      ),
    );
  }

  page.append(
    h(
      "div",
      { class: "cols c3" },
      stat(c.datasets, "datasets"),
      stat(c.models, "registered models"),
      stat(c.experiments, "experiments"),
    ),
  );
  page.append(
    h(
      "div",
      { class: "split", style: { gridTemplateColumns: "1fr 320px" } },
      h(
        "div",
        { class: "stack" },
        card("Running now", activeBox),
        card(
          "Recent jobs",
          jobs.length
            ? table(
                [
                  {
                    label: "Job",
                    render: (j) => h("a", { href: `#/jobs/${j.id}` }, JOB_LABEL[j.type] || j.type),
                  },
                  { label: "Status", render: (j) => jobStatusBadge(j.status) },
                  { label: "Took", render: (j) => duration(j.durationMs) },
                  { label: "Started", render: (j) => fmt.ago(j.createdAt) },
                  {
                    label: "",
                    render: (j) =>
                      j.runId ? h("a", { class: "btn sm", href: `#/runs/${j.runId}` }, "Run") : "",
                  },
                ],
                jobs.slice(0, 8),
                { dense: true },
              )
            : empty("No jobs yet", "Everything you train or analyse shows up here."),
          { flat: jobs.length > 0 },
        ),
        modelsRes.models.length
          ? card(
              "Registered models",
              table(
                [
                  {
                    label: "Model",
                    render: (m) =>
                      h(
                        "a",
                        { href: `#/models/${encodeURIComponent(m.name)}` },
                        h("b", null, m.name),
                      ),
                  },
                  { label: "Algorithm", key: "algorithm" },
                  { label: "Task", key: "task" },
                  { label: "Versions", key: "versions" },
                  {
                    label: "Production",
                    render: (m) => (m.production ? badge(`v${m.production}`, "up") : badge("none")),
                  },
                ],
                modelsRes.models.slice(0, 6),
                { dense: true },
              ),
              { flat: true },
            )
          : null,
      ),
      h(
        "div",
        { class: "stack" },
        card("Your allowance", meters),
        card(
          "Limits",
          kv([
            ["Rows per dataset", fmt.num(lim.maxRows)],
            ["Columns", lim.maxCols],
            ["Job time limit", `${lim.jobTimeoutSec / 60} min`],
            ["Queued jobs", lim.maxQueued],
            ["Notebook", lim.notebook ? "allowed" : "not allowed"],
          ]),
        ),
      ),
    ),
  );

  if (history.jobs.length >= 5) page.append(activityCard(history.jobs));

  if (isStaff())
    page.append(
      callout(
        "",
        "You are signed in as staff, so you can see every learner's jobs from ",
        h("a", { href: "#/admin" }, "Service admin"),
        ".",
      ),
    );
  void barList;
  void metricFmt;
  return { node: page, cleanup: () => unfollow.forEach((f) => f()) };
}

function meter(label, text, pct) {
  const clamp = Math.max(0, Math.min(100, pct));
  return h(
    "div",
    null,
    h(
      "div",
      { class: "row small" },
      h("span", { class: "grow" }, label),
      h("span", { class: "muted" }, text),
    ),
    h(
      "div",
      { class: "meter", style: { marginTop: "3px" } },
      h("i", {
        style: {
          width: `${clamp}%`,
          background: clamp > 85 ? "var(--down)" : clamp > 65 ? "var(--warn)" : "",
        },
      }),
    ),
  );
}

// ---------------------------------------------------------------- activity from the job history
function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function activityCard(jobs) {
  const byStatus = {};
  for (const j of jobs) byStatus[j.status] = (byStatus[j.status] || 0) + 1;

  const byType = new Map();
  for (const j of jobs) {
    if (j.durationMs === null || j.durationMs === undefined || j.status !== "succeeded") continue;
    if (!byType.has(j.type)) byType.set(j.type, []);
    byType.get(j.type).push(j.durationMs);
  }
  const typical = [...byType.entries()]
    .map(([type, ms]) => ({
      label: `${JOB_LABEL[type] || type} (${ms.length})`,
      value: median(ms) / 1000,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);

  const days = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (let i = 6; i >= 0; i -= 1) {
    const day = new Date(today.getTime() - i * 86400000);
    const next = new Date(day.getTime() + 86400000);
    days.push({
      label: day.toLocaleDateString(undefined, { weekday: "short" }),
      value: jobs.filter((j) => {
        const t = new Date(j.createdAt).getTime();
        return t >= day.getTime() && t < next.getTime();
      }).length,
    });
  }

  const failed = jobs.filter((j) => j.status === "failed").slice(0, 5);
  return card(
    `Your last ${jobs.length} jobs`,
    h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row wrap" },
        ...Object.entries(byStatus).map(([s, n]) => h("span", null, jobStatusBadge(s), ` ${n}`)),
      ),
      h(
        "div",
        { class: "cols c2" },
        h(
          "div",
          null,
          h("h4", null, "Jobs started per day"),
          barChart({ items: days, horizontal: false, format: (v) => String(v), height: 190 }),
        ),
        h(
          "div",
          null,
          h("h4", null, "Typical time to finish (seconds)"),
          typical.length
            ? barChart({ items: typical, format: (v) => (v < 10 ? v.toFixed(1) : v.toFixed(0)) })
            : h("p", { class: "muted" }, "No finished jobs yet."),
        ),
      ),
      failed.length
        ? h(
            "div",
            null,
            h("h4", null, "Recent failures"),
            table(
              [
                {
                  label: "Job",
                  render: (j) => h("a", { href: `#/jobs/${j.id}` }, JOB_LABEL[j.type] || j.type),
                },
                { label: "When", render: (j) => fmt.ago(j.createdAt) },
                {
                  label: "Why",
                  render: (j) => h("span", { class: "small" }, j.error?.message || ""),
                },
              ],
              failed,
              { dense: true },
            ),
          )
        : null,
    ),
  );
}
