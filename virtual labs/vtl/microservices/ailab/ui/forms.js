// Shared form pieces for AILAB: cached catalogues, dataset and model pickers, schema-driven parameter forms, and job submission.
import {
  h,
  get,
  post,
  field,
  mount,
  toast,
  navigate,
  badge,
  describeError,
  ApiError,
  fmt,
} from "./kit.js";

// ---------------------------------------------------------------- cached catalogues
let capsCache = null;
let datasetsCache = null;
let modelsCache = null;

export async function capabilities() {
  if (!capsCache) capsCache = await get("/capabilities");
  return capsCache;
}

export async function datasetList(force = false) {
  if (!datasetsCache || force) datasetsCache = (await get("/datasets")).datasets;
  return datasetsCache;
}

export async function modelList(force = false) {
  if (!modelsCache || force) modelsCache = (await get("/models")).models;
  return modelsCache;
}

export const invalidateCatalogues = () => {
  datasetsCache = null;
  modelsCache = null;
};

// ---------------------------------------------------------------- status helpers
const STATUS_KIND = {
  succeeded: "up",
  running: "info",
  queued: "",
  failed: "down",
  cancelled: "warn",
  timeout: "down",
  interrupted: "warn",
};
export const jobStatusBadge = (status) => badge(status, STATUS_KIND[status] ?? "");
export const TERMINAL = new Set(["succeeded", "failed", "cancelled", "timeout", "interrupted"]);

export const duration = (ms) => {
  if (ms === null || ms === undefined) return "–";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
};

export const metricFmt = (v) =>
  v === null || v === undefined || Number.isNaN(v)
    ? "–"
    : Math.abs(v) >= 1000
      ? v.toFixed(0)
      : Math.abs(v) >= 10
        ? v.toFixed(2)
        : v.toFixed(4);

export const JOB_LABEL = {
  profile: "Profile",
  train: "Train",
  tune: "Tune",
  automl: "AutoML",
  cv: "Compare by CV",
  explain: "Explain",
  drift: "Drift check",
  fairness: "Fairness audit",
  batch_predict: "Batch predict",
  cluster: "Cluster",
  embed: "Embed",
  anomaly: "Anomalies",
  forecast: "Forecast",
  train_lm: "Language model",
  playground: "Playground",
  rl: "Reinforcement learning",
  nlp: "Text analysis",
  notebook: "Notebook",
};

// ---------------------------------------------------------------- pickers
/** Dataset dropdown. options.filter(meta) narrows the list. get() returns the id; meta() the full record. */
export async function datasetPicker(label = "Dataset", { value, filter, onChange, hint } = {}) {
  const all = (await datasetList()).filter((d) => !filter || filter(d));
  const f = field(label, {
    type: "select",
    value: value || all[0]?.id,
    options: all.length
      ? all.map((d) => [d.id, `${d.name} (${fmt.num(d.rows)} rows, ${d.cols} columns)`])
      : [["", "No datasets yet"]],
    hint,
  });
  f.meta = () => all.find((d) => d.id === f.get()) || null;
  f.empty = !all.length;
  if (onChange) f.input.addEventListener("change", () => onChange(f.meta()));
  return f;
}

export function columnSelect(
  label,
  meta,
  { filter, value, allowNone = false, noneLabel = "None" } = {},
) {
  const cols = (meta?.schema || []).filter((c) => !filter || filter(c));
  return field(label, {
    type: "select",
    value: value ?? (allowNone ? "" : cols[0]?.name),
    options: [
      ...(allowNone ? [["", noneLabel]] : []),
      ...cols.map((c) => [c.name, `${c.name} (${c.type})`]),
    ],
  });
}

/** Multi-select of columns as toggle chips. get() returns the chosen names. */
export function columnChips(meta, { selected = [], filter, onChange } = {}) {
  const chosen = new Set(selected);
  const box = h("div");
  const draw = () =>
    mount(
      box,
      (meta?.schema || [])
        .filter((c) => !filter || filter(c))
        .map((c) =>
          h(
            "button",
            {
              type: "button",
              class: `colchip ${chosen.has(c.name) ? "sel" : ""}`,
              title: c.type,
              onclick: () => {
                if (chosen.has(c.name)) chosen.delete(c.name);
                else chosen.add(c.name);
                draw();
                onChange?.([...chosen]);
              },
            },
            c.name,
            h("span", { class: "muted small" }, c.type[0]),
          ),
        ),
    );
  draw();
  return {
    node: box,
    get: () => [...chosen],
    set: (list) => {
      chosen.clear();
      list.forEach((x) => chosen.add(x));
      draw();
    },
    redraw: draw,
  };
}

export async function modelPicker(label = "Model", { value, task } = {}) {
  const all = (await modelList()).filter((m) => !task || m.task === task);
  const f = field(label, {
    type: "select",
    value: value || all[0]?.name,
    options: all.length
      ? all.map((m) => [m.name, `${m.name} (${m.algorithm}, ${m.task}, v${m.latest})`])
      : [["", "No models registered yet"]],
  });
  f.empty = !all.length;
  return f;
}

// ---------------------------------------------------------------- parameter forms generated from the algorithm schemas
/**
 * schema: {name: {type, default, min, max, choices, description, log}}.
 * Returns {node, get(), reset()}. get() lists only values that differ from the default, so specs stay short.
 */
export function paramsForm(schema, initial = {}) {
  const entries = Object.entries(schema || {});
  const controls = {};
  const grid = h("div", { class: "params" });
  for (const [name, p] of entries) {
    const start = initial[name] ?? p.default;
    let f;
    const hint = p.description;
    if (p.type === "enum")
      f = field(name, { type: "select", value: start, options: p.choices, hint });
    else if (p.type === "bool") f = field(name, { type: "checkbox", value: start, hint });
    else if (p.type === "intlist")
      f = field(name, {
        value: Array.isArray(start) ? start.join(", ") : "",
        hint: `${hint || ""} Comma separated.`.trim(),
      });
    else if (p.type === "int" || p.type === "float")
      f = field(name, {
        type: "number",
        value: start ?? "",
        min: p.min,
        max: p.max,
        step: p.type === "int" ? 1 : "any",
        hint: `${hint || ""}${p.min !== undefined ? ` (${p.min} to ${p.max})` : ""}`.trim(),
      });
    else f = field(name, { value: start ?? "", hint });
    controls[name] = { f, p };
    grid.append(f.node);
  }
  if (!entries.length) grid.append(h("p", { class: "muted" }, "This algorithm has no settings."));
  const read = (name, { f, p }) => {
    if (p.type === "bool") return f.get();
    if (p.type === "intlist") {
      const v = f
        .get()
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .map(Number);
      return v.length && v.every(Number.isFinite) ? v : p.default;
    }
    if (p.type === "int") {
      const v = f.get();
      return v === null ? p.default : Math.round(v);
    }
    if (p.type === "float") {
      const v = f.get();
      return v === null ? p.default : v;
    }
    return f.get() === "" ? p.default : f.get();
  };
  return {
    node: grid,
    get() {
      const out = {};
      for (const [name, c] of Object.entries(controls)) {
        const v = read(name, c);
        if (JSON.stringify(v) !== JSON.stringify(c.p.default) && v !== undefined && v !== "")
          out[name] = v;
      }
      return out;
    },
    all() {
      return Object.fromEntries(Object.entries(controls).map(([n, c]) => [n, read(n, c)]));
    },
  };
}

// ---------------------------------------------------------------- submission
/**
 * Submit a job and go to its page. The service rate limits bursts of submissions and caps queued jobs; both are explained plainly.
 * extra: {register:{name}, experiment, priority}
 */
export async function submitJob(type, spec, extra = {}) {
  try {
    const job = await post("/jobs", { type, spec, ...extra });
    toast(`${JOB_LABEL[type] || type} job queued`, "good");
    navigate(`/jobs/${job.id}`);
    return job;
  } catch (e) {
    if (e instanceof ApiError && e.status === 429)
      toast("Too many jobs started at once. Wait a few seconds and submit again.", "err");
    else toast(describeError(e), "err");
    return null;
  }
}

/** A "no datasets" notice with a route to the data screen. */
export function noDataNotice() {
  return h(
    "div",
    { class: "callout warn" },
    "You have no datasets yet. ",
    h("a", { href: "#/datasets" }, "Upload a CSV or generate one"),
    " first.",
  );
}
