// Service administration for staff: workers, queue, running jobs, users, and the audit chain.
import {
  h,
  get,
  post,
  mount,
  badge,
  callout,
  table,
  fmt,
  card,
  stat,
  pageHead,
  empty,
  tabs,
  kv,
  attempt,
  describeError,
  confirmDialog,
  field,
  session,
} from "./kit.js";
import { jobStatusBadge, JOB_LABEL, duration } from "./forms.js";

export async function adminPage() {
  if (session.me.role === "student")
    return h(
      "div",
      { class: "page" },
      callout("warn", "This screen is for trainers and administrators."),
    );
  const page = h("div", { class: "page stack" });
  const body = h("div");
  let tab = "overview";
  const bar = tabs(
    [
      ["overview", "Workers and queue"],
      ["users", "Users"],
      ["jobs", "Jobs"],
      ...(session.me.role === "admin" ? [["audit", "Audit chain"]] : []),
    ],
    tab,
    (k) => {
      tab = k;
      draw();
    },
  );
  const draw = () => ({ overview, users, jobs, audit })[tab]();

  async function overview() {
    mount(body, h("p", { class: "muted" }, "Reading the service…"));
    try {
      const o = await get("/admin/overview");
      const w = o.jobs.workers;
      const t = o.jobs.totals;
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          h(
            "div",
            { class: "cols c3" },
            stat(`${w.busy} of ${w.configured}`, "workers busy"),
            stat(o.jobs.queue.length, "jobs waiting", o.jobs.queue.length > 5 ? "warnc" : ""),
            stat(w.restarts, "worker restarts", w.restarts ? "warnc" : ""),
          ),
          h(
            "div",
            { class: "cols c2" },
            card(
              "Since the service started",
              kv([
                ["Submitted", t.submitted],
                ["Succeeded", t.succeeded],
                ["Failed", t.failed],
                ["Cancelled", t.cancelled],
                ["Timed out", t.timeout],
                ["Average wait", duration(Math.round(t.avgWaitMs))],
                ["Average run time", duration(Math.round(t.avgRunMs))],
              ]),
            ),
            card(
              "Queue",
              h(
                "div",
                { class: "stack" },
                kv([
                  ["Waiting", o.jobs.queue.length],
                  ["Longest wait", duration(o.jobs.queue.oldestWaitMs)],
                ]),
                Object.keys(o.jobs.queue.byUser || {}).length
                  ? table(
                      [
                        { label: "User", render: ([u]) => u },
                        { label: "Queued", render: ([, n]) => n },
                      ],
                      Object.entries(o.jobs.queue.byUser),
                      { dense: true },
                    )
                  : h("p", { class: "muted" }, "Nobody is waiting."),
              ),
            ),
          ),
          card(
            "Running now",
            table(
              [
                {
                  label: "Job",
                  render: (j) => h("a", { href: `#/jobs/${j.id}` }, JOB_LABEL[j.type] || j.type),
                },
                { label: "User", key: "userId" },
                { label: "Progress", render: (j) => `${Math.round((j.progress || 0) * 100)}%` },
                {
                  label: "Running for",
                  render: (j) =>
                    duration(Date.now() - new Date(j.startedAt || j.createdAt).getTime()),
                },
                {
                  label: "",
                  render: (j) =>
                    h(
                      "button",
                      {
                        class: "btn sm danger",
                        type: "button",
                        onclick: async () => {
                          if (
                            !(await confirmDialog(
                              "Cancel job",
                              `Cancel ${j.userId}'s ${JOB_LABEL[j.type] || j.type} job?`,
                              { confirmLabel: "Cancel it", danger: true },
                            ))
                          )
                            return;
                          if (
                            await attempt(() => post(`/admin/jobs/${j.id}/cancel`), {
                              ok: "Cancelled",
                            })
                          )
                            overview();
                        },
                      },
                      "Cancel",
                    ),
                },
              ],
              o.jobs.running,
              { dense: true, empty: empty("No jobs running") },
            ),
            { flat: true },
          ),
          o.serving.length
            ? card(
                "Models being served",
                table(
                  [
                    { label: "Owner", key: "owner" },
                    { label: "Model", key: "model" },
                    { label: "Requests", key: "requests" },
                    {
                      label: "Errors",
                      render: (s) => (s.errors ? h("span", { class: "bad" }, s.errors) : "0"),
                    },
                  ],
                  o.serving,
                  { dense: true },
                ),
                { flat: true },
              )
            : null,
          h(
            "div",
            { class: "btn-row" },
            h("button", { class: "btn", type: "button", onclick: overview }, "Refresh"),
          ),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  async function users() {
    mount(body, h("p", { class: "muted" }, "Loading…"));
    try {
      const { users: list } = await get("/admin/users");
      mount(
        body,
        card(
          null,
          table(
            [
              { label: "User", render: (u) => h("b", null, u.id), key: "id" },
              { label: "Storage", render: (u) => fmt.bytes(u.storageBytes), key: "storageBytes" },
              { label: "Datasets", key: "datasets" },
              { label: "Models", key: "models" },
              { label: "Jobs", key: "jobs" },
            ],
            list,
            { empty: empty("No users have stored anything yet") },
          ),
          { flat: true },
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  async function jobs() {
    const who = field("Show this user's jobs", {
      placeholder: "blank shows running and queued jobs for everyone",
    });
    const out = h("div");
    const load = async () => {
      mount(out, h("p", { class: "muted" }, "Loading…"));
      try {
        const { jobs: list } = await get(
          `/admin/jobs${who.get().trim() ? `?user=${encodeURIComponent(who.get().trim())}` : ""}`,
        );
        mount(
          out,
          table(
            [
              {
                label: "Job",
                render: (j) => h("a", { href: `#/jobs/${j.id}` }, JOB_LABEL[j.type] || j.type),
              },
              { label: "User", key: "userId" },
              { label: "Status", render: (j) => jobStatusBadge(j.status) },
              { label: "Started", render: (j) => fmt.ago(j.createdAt) },
              { label: "Took", render: (j) => duration(j.durationMs) },
            ],
            list,
            { dense: true, empty: empty("No jobs") },
          ),
        );
      } catch (e) {
        mount(out, callout("bad", describeError(e)));
      }
    };
    who.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") load();
    });
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "row", style: { alignItems: "end" } },
          h("div", { class: "grow" }, who.node),
          h("button", { class: "btn primary", type: "button", onclick: load }, "Show"),
        ),
        out,
      ),
    );
    load();
  }

  async function audit() {
    mount(body, h("p", { class: "muted" }, "Loading…"));
    try {
      const r = await get("/admin/audit?limit=200");
      const ok = r.verify.ok;
      mount(
        body,
        h(
          "div",
          { class: "stack" },
          ok
            ? callout(
                "good",
                h("b", null, "The audit chain verifies. "),
                `${r.verify.entries ?? r.entries.length} entries link to each other, so none was changed or removed.`,
              )
            : callout("bad", h("b", null, "The audit chain is broken. "), JSON.stringify(r.verify)),
          table(
            [
              { label: "#", key: "seq" },
              { label: "Time", render: (e) => fmt.time(e.ts) },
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
            ],
            [...r.entries].reverse(),
            { dense: true },
          ),
        ),
      );
    } catch (e) {
      mount(body, callout("bad", describeError(e)));
    }
  }

  page.append(pageHead("Service admin", "The state of the lab service. Staff only."), bar, body);
  draw();
  return page;
}
