// Jobs: the list, and the job page that streams progress and metrics live, then shows the finished result.
import {
  h,
  get,
  post,
  del,
  api,
  mount,
  badge,
  callout,
  table,
  fmt,
  card,
  stat,
  pageHead,
  empty,
  kv,
  attempt,
  describeError,
  confirmDialog,
  follow,
  field,
  copyText,
  toast,
  isStaff,
  session,
  segmented,
} from "./kit.js";
import { jobStatusBadge, JOB_LABEL, TERMINAL, duration, metricFmt, capabilities } from "./forms.js";
import { lineChart, barChart, scatterChart, gridCanvas, box, colorOf } from "./charts.js";
import { renderResult } from "./results.js";

// ---------------------------------------------------------------- list
export async function jobsPage({ query }) {
  const filter = { status: query.status || "", type: query.type || "" };
  const page = h("div", { class: "page stack" });
  const out = h("div");
  const offs = [];
  let jobs = [];

  const load = async () => {
    const q = new URLSearchParams({ limit: "150" });
    if (filter.status) q.set("status", filter.status);
    if (filter.type) q.set("type", filter.type);
    jobs = (await get(`/jobs?${q}`)).jobs;
    draw();
    offs.splice(0).forEach((f) => f());
    for (const j of jobs.filter((x) => !TERMINAL.has(x.status))) {
      offs.push(
        follow(`job:${j.id}`, ({ type, data }) => {
          if (type === "progress") {
            j.progress = data.fraction;
            j.message = data.message;
            j.status = "running";
          } else if (type === "started") j.status = "running";
          else if (type === "done") {
            j.status = data.status;
            j.progress = 1;
            j.durationMs = data.durationMs;
          }
          draw();
        }),
      );
    }
  };

  const draw = () =>
    mount(
      out,
      table(
        [
          {
            label: "Job",
            render: (j) =>
              h(
                "div",
                null,
                h("a", { href: `#/jobs/${j.id}` }, h("b", null, JOB_LABEL[j.type] || j.type)),
                h("div", { class: "muted small mono" }, j.id),
              ),
            sort: (j) => j.type,
          },
          { label: "Status", render: (j) => jobStatusBadge(j.status), key: "status" },
          {
            label: "Progress",
            sortable: false,
            render: (j) =>
              TERMINAL.has(j.status)
                ? ""
                : h(
                    "div",
                    { class: "jobbar", style: { minWidth: "150px" } },
                    h(
                      "div",
                      { class: `meter ${j.status === "running" ? "run" : ""} grow` },
                      h("i", { style: { width: `${Math.round((j.progress || 0) * 100)}%` } }),
                    ),
                    h("span", { class: "small muted" }, `${Math.round((j.progress || 0) * 100)}%`),
                  ),
          },
          { label: "Took", render: (j) => duration(j.durationMs), key: "durationMs" },
          { label: "Started", render: (j) => fmt.ago(j.createdAt), key: "createdAt" },
          ...(isStaff() ? [{ label: "User", key: "userId" }] : []),
          {
            label: "",
            class: "right nowrap",
            sortable: false,
            render: (j) =>
              h(
                "div",
                { class: "btn-row", style: { justifyContent: "flex-end" } },
                j.runId ? h("a", { class: "btn sm", href: `#/runs/${j.runId}` }, "Run") : null,
                !TERMINAL.has(j.status)
                  ? h(
                      "button",
                      {
                        class: "btn sm danger",
                        type: "button",
                        onclick: async () => {
                          if (await attempt(() => del(`/jobs/${j.id}`), { ok: "Cancel requested" }))
                            load();
                        },
                      },
                      "Cancel",
                    )
                  : null,
              ),
          },
        ],
        jobs,
        {
          empty: empty("No jobs match", "Train something, run an analysis, or clear the filters."),
        },
      ),
    );

  const caps = await capabilities();
  const status = field("Status", {
    type: "select",
    value: filter.status,
    options: [["", "Any"], "queued", "running", "succeeded", "failed", "cancelled", "timeout"],
  });
  const type = field("Kind", {
    type: "select",
    value: filter.type,
    options: [["", "Any"], ...caps.jobTypes.map((j) => [j.type, JOB_LABEL[j.type] || j.type])],
  });
  status.input.addEventListener("change", () => {
    filter.status = status.get();
    load();
  });
  type.input.addEventListener("change", () => {
    filter.type = type.get();
    load();
  });
  page.append(
    pageHead("Jobs", "Everything that has run or is running. Running jobs update live."),
    h(
      "div",
      { class: "filters" },
      status.node,
      type.node,
      h("button", { class: "btn", type: "button", onclick: load }, "Refresh"),
    ),
    card(null, out, { flat: true }),
  );
  await load();
  return { node: page, cleanup: () => offs.forEach((f) => f()) };
}

// ---------------------------------------------------------------- live state built from the event stream
function newLive() {
  return {
    metrics: new Map(),
    trials: [],
    folds: [],
    curve: [],
    algos: [],
    automl: [],
    frames: [],
    frame: null,
    lm: [],
    notebook: [],
    kcands: [],
    log: [],
    data: null,
    lastSeq: 0,
  };
}

function applyEvent(live, ev) {
  if (ev.seq && ev.seq <= live.lastSeq) return false;
  if (ev.seq) live.lastSeq = ev.seq;
  const d = ev.data || {};
  const at = new Date(ev.ts || Date.now()).toLocaleTimeString();
  switch (ev.type) {
    case "progress":
      if (d.message && live.log.at(-1)?.text !== d.message) live.log.push({ at, text: d.message });
      break;
    case "metrics":
      for (const m of d.entries || []) {
        if (!live.metrics.has(m.key)) live.metrics.set(m.key, []);
        live.metrics.get(m.key).push([m.step ?? live.metrics.get(m.key).length, m.value]);
      }
      break;
    case "trial":
      live.trials.push(d);
      break;
    case "cv.fold":
      live.folds.push(d);
      break;
    case "learning.point":
      live.curve.push(d);
      break;
    case "cv.algorithm":
      live.algos.push(d);
      break;
    case "k.candidate":
      live.kcands.push(d);
      break;
    case "data":
      live.data = d;
      break;
    case "playground.frame":
      live.frame = d;
      live.frames.push({
        epoch: d.epoch,
        trainLoss: d.trainLoss,
        testLoss: d.testLoss,
        trainAcc: d.trainAcc,
        testAcc: d.testAcc,
      });
      break;
    case "lm.sample":
      live.lm.push(d);
      break;
    case "notebook.output":
      live.notebook.push(d.text);
      break;
    default:
      if (ev.type.startsWith("automl.")) live.automl.push({ ...d, kind: ev.type.slice(7) });
  }
  if (ev.type === "error" || (ev.type === "log" && d.level === "error"))
    live.log.push({ at, text: d.message || JSON.stringify(d), err: true });
  return true;
}

// ---------------------------------------------------------------- job page
export async function jobPage({ id }) {
  let job = await get(`/jobs/${id}`);
  const live = newLive();
  const page = h("div", { class: "page stack" });
  const head = h("div");
  const progressBox = h("div");
  const liveBox = h("div", { class: "stack" });
  const resultBox = h("div", { class: "stack" });
  let off = null;
  let resultShown = false;
  let timer = null;

  const drawHead = () =>
    mount(
      head,
      pageHead(
        JOB_LABEL[job.type] || job.type,
        h(
          "span",
          null,
          jobStatusBadge(job.status),
          " ",
          h("span", { class: "mono small muted" }, job.id),
          job.durationMs !== null && job.durationMs !== undefined
            ? ` · took ${duration(job.durationMs)}`
            : "",
        ),
        [
          h("a", { class: "btn", href: "#/jobs" }, "All jobs"),
          job.runId ? h("a", { class: "btn", href: `#/runs/${job.runId}` }, "Run record") : null,
          h(
            "button",
            { class: "btn", type: "button", onclick: () => specDialog() },
            "Settings used",
          ),
          TERMINAL.has(job.status)
            ? h("button", { class: "btn", type: "button", onclick: rerun }, "Run again")
            : h("button", { class: "btn danger", type: "button", onclick: cancel }, "Cancel"),
        ],
      ),
    );

  async function cancel() {
    if (
      !(await confirmDialog("Cancel this job", "Stop it now? Work done so far is discarded.", {
        confirmLabel: "Cancel job",
        danger: true,
      }))
    )
      return;
    await attempt(() => del(`/jobs/${id}`), { ok: "Cancel requested" });
  }

  async function rerun() {
    try {
      const j = await post("/jobs", { type: job.type, spec: job.spec });
      toast("Queued again", "good");
      location.hash = `#/jobs/${j.id}`;
    } catch (e) {
      toast(
        e.status === 429 ? "Too many jobs started at once. Wait a few seconds." : describeError(e),
        "err",
      );
    }
  }

  function specDialog() {
    const text = JSON.stringify(job.spec, null, 2);
    import("./kit.js").then(({ dialog }) =>
      dialog({
        title: "Settings used",
        wide: true,
        content: h("pre", { class: "code" }, text),
        buttons: [
          {
            label: "Copy",
            onClick: () => {
              copyText(text);
              return false;
            },
          },
          { label: "Close", kind: "primary" },
        ],
      }),
    );
  }

  const drawProgress = () => {
    const running = !TERMINAL.has(job.status);
    mount(
      progressBox,
      h(
        "section",
        { class: "card" },
        h(
          "div",
          { class: "card-b stack", style: { gap: "8px" } },
          h(
            "div",
            { class: "jobbar" },
            h(
              "div",
              {
                class: `meter ${job.status === "running" ? "run" : ""} grow`,
                style: { height: "10px" },
              },
              h("i", {
                style: {
                  width: `${Math.round((job.progress || 0) * 100)}%`,
                  background:
                    job.status === "failed"
                      ? "var(--down)"
                      : job.status === "succeeded"
                        ? "var(--up)"
                        : "",
                },
              }),
            ),
            h("b", null, `${Math.round((job.progress || 0) * 100)}%`),
          ),
          h(
            "div",
            { class: "muted" },
            running
              ? job.status === "queued"
                ? "Waiting for a free worker…"
                : job.message || "Starting…"
              : job.status === "succeeded"
                ? "Finished."
                : job.status === "cancelled"
                  ? "Cancelled."
                  : job.message || "",
          ),
          job.error
            ? callout(
                "bad",
                h(
                  "b",
                  null,
                  `${job.error.code ? `${job.error.code}: ` : ""}${job.error.message || "The job failed."}`,
                ),
                job.error.hint ? h("div", null, job.error.hint) : null,
              )
            : null,
          live.data
            ? h(
                "div",
                { class: "row wrap small" },
                live.data.rows !== undefined ? badge(`${fmt.num(live.data.rows)} rows`) : null,
                live.data.train !== undefined ? badge(`${fmt.num(live.data.train)} train`) : null,
                live.data.test !== undefined ? badge(`${fmt.num(live.data.test)} test`) : null,
                live.data.features !== undefined ? badge(`${live.data.features} features`) : null,
                live.data.task ? badge(live.data.task, "info") : null,
                ...(live.data.warnings || []).map((w) =>
                  badge(typeof w === "string" ? w.slice(0, 80) : "warning", "warn"),
                ),
              )
            : null,
        ),
      ),
    );
  };

  // ---------------------------------------------------------------- live visuals
  function drawLive() {
    const parts = [];
    const metricKeys = [...live.metrics.keys()];
    const groups = groupMetrics(metricKeys);
    for (const g of groups.slice(0, 6)) {
      parts.push(
        box(
          g.title,
          lineChart({
            series: g.keys.map((k, i) => ({
              name: k,
              color: colorOf(i),
              points: live.metrics.get(k),
            })),
            height: 220,
            xLabel: g.xLabel,
            markers: false,
          }),
        ),
      );
    }
    if (live.frame && job.type === "playground") parts.unshift(playgroundView());
    if (job.type === "lm" || job.type === "train_lm") {
      if (live.lm.length)
        parts.push(
          card(
            "Samples from the model",
            h(
              "div",
              { class: "stack" },
              live.lm
                .slice(-4)
                .reverse()
                .map((s) =>
                  h(
                    "div",
                    null,
                    h("div", { class: "small muted" }, `step ${s.step}`),
                    h("pre", { class: "code" }, s.text),
                  ),
                ),
            ),
          ),
        );
    }
    if (live.trials.length) parts.push(trialsView());
    if (live.algos.length)
      parts.push(
        card(
          "Algorithms so far",
          barChart({
            items: live.algos.map((a) => ({ label: a.algorithm, value: a.mean, error: a.std })),
            format: metricFmt,
          }),
        ),
      );
    if (live.kcands.length)
      parts.push(
        box(
          "Cluster count candidates",
          lineChart({
            series: [{ name: "silhouette", points: live.kcands.map((k) => [k.k, k.silhouette]) }],
            xLabel: "clusters (k)",
            height: 200,
            markers: true,
          }),
        ),
      );
    if (live.curve.length)
      parts.push(
        box(
          "Learning curve so far",
          lineChart({
            series: [
              { name: "train", points: live.curve.map((p) => [p.n, p.train]) },
              { name: "validation", points: live.curve.map((p) => [p.n, p.validation]) },
            ],
            xLabel: "training rows",
            height: 220,
            markers: true,
          }),
        ),
      );
    if (live.automl.length) parts.push(automlView());
    if (live.notebook.length)
      parts.push(card("Notebook output", h("pre", { class: "code" }, live.notebook.join("\n"))));
    if (live.log.length)
      parts.push(
        card(
          "Log",
          h(
            "div",
            { class: "logbox" },
            live.log
              .slice(-60)
              .map((l) =>
                h("div", { class: l.err ? "err" : "" }, h("span", { class: "t" }, l.at), l.text),
              ),
          ),
        ),
      );
    mount(liveBox, parts);
  }

  function groupMetrics(keys) {
    const taken = new Set();
    const out = [];
    const add = (title, test, xLabel) => {
      const ks = keys.filter((k) => !taken.has(k) && test(k));
      if (ks.length) {
        ks.forEach((k) => taken.add(k));
        out.push({ title, keys: ks, xLabel });
      }
    };
    add("Loss", (k) => /loss/i.test(k), "epoch or step");
    add("Accuracy", (k) => /acc/i.test(k), "epoch");
    add("Trial score and best so far", (k) => /trial_score|best_so_far/.test(k), "trial");
    add("Out-of-bag score", (k) => /oob/.test(k), "trees");
    add("Cross-validation", (k) => /^cv_/.test(k), "algorithm");
    for (const k of keys.filter((x) => !taken.has(x)))
      out.push({ title: k.replace(/_/g, " "), keys: [k], xLabel: "step" });
    return out;
  }

  function playgroundView() {
    const f = live.frame;
    const n = Math.round(Math.sqrt(f.grid.length));
    return h(
      "div",
      { class: "cols c2" },
      card(
        `Decision boundary, epoch ${f.epoch}`,
        h(
          "div",
          { class: "stack" },
          gridCanvas({ n, values: f.grid.map((p) => (p > 0.5 ? 1 : 0)), probs: f.grid }),
          h(
            "p",
            { class: "hint" },
            "Colour shows the network's predicted probability across the plane. It redraws after every epoch.",
          ),
        ),
      ),
      card(
        "This epoch",
        kv([
          ["Training loss", metricFmt(f.trainLoss)],
          ["Test loss", metricFmt(f.testLoss)],
          [
            "Training accuracy",
            f.trainAcc === undefined ? "" : `${(f.trainAcc * 100).toFixed(1)}%`,
          ],
          ["Test accuracy", f.testAcc === undefined ? "" : `${(f.testAcc * 100).toFixed(1)}%`],
        ]),
      ),
    );
  }

  function trialsView() {
    const sorted = live.trials.map((t, i) => ({ ...t, n: i + 1 }));
    const best = [...sorted].sort((a, b) => b.value - a.value)[0];
    return card(
      `Trials (${sorted.length})`,
      h(
        "div",
        { class: "stack" },
        best
          ? callout(
              "",
              h("b", null, "Best so far: "),
              h("code", null, JSON.stringify(best.params)),
              ` scoring ${metricFmt(best.value)}`,
            )
          : null,
        table(
          [
            { label: "#", key: "n" },
            { label: "Score", render: (t) => metricFmt(t.value), key: "value" },
            { label: "± std", render: (t) => metricFmt(t.std) },
            { label: "Fit time", render: (t) => duration(t.fitMs) },
            {
              label: "Settings",
              render: (t) => h("code", { class: "small" }, JSON.stringify(t.params)),
            },
          ],
          sorted.slice(-30).reverse(),
          { dense: true },
        ),
      ),
    );
  }

  function automlView() {
    const cands = live.automl.filter((e) => e.kind === "candidate");
    return card(
      "AutoML progress",
      h(
        "div",
        { class: "stack" },
        live.automl.find((e) => e.kind === "baseline")
          ? callout(
              "",
              h("b", null, "Baseline score: "),
              metricFmt(live.automl.find((e) => e.kind === "baseline").score),
              ". Anything that does not beat it has learned nothing.",
            )
          : null,
        cands.length
          ? barChart({
              items: cands.map((c) => ({
                label: `${c.label}${c.stage === "tuned" ? " (tuned)" : ""}`,
                value: c.score,
                error: c.std,
                color: c.beatsBaseline ? undefined : "#b9b3a4",
              })),
              format: metricFmt,
              title: "Candidates, cross-validated",
            })
          : null,
        live.automl
          .filter((e) => ["tuning", "ensemble", "final"].includes(e.kind))
          .map((e) =>
            h(
              "div",
              { class: "small" },
              badge(`${(e.elapsedMs / 1000).toFixed(1)} s`),
              " ",
              e.kind === "tuning"
                ? `Tuning ${e.algorithm} (${e.trials} trials)`
                : e.kind === "ensemble"
                  ? `Ensemble of ${e.members.map((m) => `${m.label} ${Math.round(m.weight * 100)}%`).join(", ")}`
                  : `Chosen: ${e.label}`,
            ),
          ),
      ),
    );
  }

  // ---------------------------------------------------------------- results
  async function showResult() {
    if (resultShown || job.status !== "succeeded") return;
    resultShown = true;
    mount(resultBox, h("p", { class: "muted" }, "Loading the result…"));
    try {
      mount(resultBox, await renderResult(job, await get(`/jobs/${id}/result`)));
    } catch (e) {
      mount(
        resultBox,
        callout("bad", h("b", null, "The result could not be shown. "), describeError(e)),
      );
    }
  }

  async function refreshJob() {
    job = await get(`/jobs/${id}`);
    drawHead();
    drawProgress();
    if (TERMINAL.has(job.status)) {
      showResult();
      drawLive();
    }
  }

  // history first, then the live stream picks up where it stopped
  try {
    const hist = await get(`/jobs/${id}/events?limit=500`);
    for (const e of hist.events) applyEvent(live, e);
  } catch {
    /* history is optional */
  }
  drawHead();
  drawProgress();
  drawLive();
  if (TERMINAL.has(job.status)) showResult();
  else {
    off = follow(`job:${id}`, (ev) => {
      if (!applyEvent(live, ev)) return;
      if (ev.type === "progress") {
        job.progress = ev.data.fraction;
        job.message = ev.data.message;
        job.status = "running";
        drawProgress();
      } else if (ev.type === "started") {
        job.status = "running";
        drawHead();
      } else if (ev.type === "done") {
        refreshJob();
        return;
      }
      if (
        [
          "metrics",
          "trial",
          "cv.algorithm",
          "k.candidate",
          "learning.point",
          "playground.frame",
          "lm.sample",
          "notebook.output",
          "data",
        ].includes(ev.type) ||
        ev.type.startsWith("automl.")
      )
        schedule();
    });
    timer = setInterval(() => {
      if (!TERMINAL.has(job.status)) refreshJob().catch(() => {});
    }, 4000);
  }
  let pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    setTimeout(() => {
      pending = false;
      drawLive();
      drawProgress();
    }, 250);
  }

  page.append(head, progressBox, h("div", { class: "stack" }, resultBox, liveBox));
  return {
    node: page,
    cleanup: () => {
      off?.();
      clearInterval(timer);
    },
  };
}
