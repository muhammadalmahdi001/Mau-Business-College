// Datasets: list, upload, generate, preview, profile, derive.
import {
  h,
  get,
  post,
  patch,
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
  tabs,
  kv,
  barList,
  attempt,
  describeError,
  confirmDialog,
  promptDialog,
  navigate,
  download,
  segmented,
  toast,
  ApiError,
  dialog,
} from "./kit.js";
import { capabilities, datasetList, invalidateCatalogues, columnChips } from "./forms.js";
import { histogram, barChart, heatmap, miniHist, box, PALETTE } from "./charts.js";
import { datasetChartsTab } from "./dataset-charts.js";
import { dataFixesTab } from "./data-fixes.js";
import { datasetCompareTab } from "./dataset-compare.js";

const TYPE_KIND = { numeric: "info", categorical: "warn", boolean: "up", text: "", datetime: "" };

/** Create calls fail with a pointer to the existing dataset when the exact same data is already stored. */
async function createDataset(call) {
  try {
    const meta = await call();
    invalidateCatalogues();
    return meta;
  } catch (e) {
    if (e instanceof ApiError && e.details?.id) {
      toast(`${e.message}.`, "err");
      dialog({
        title: "Already stored",
        content: h(
          "p",
          null,
          e.message,
          ". Datasets are de-duplicated by content, so the existing one is reused.",
        ),
        buttons: [
          { label: "Stay here" },
          {
            label: "Open it",
            kind: "primary",
            onClick: () => navigate(`/datasets/${e.details.id}`),
          },
        ],
      });
    } else toast(describeError(e), "err");
    return null;
  }
}

// ---------------------------------------------------------------- list page
export async function datasetsPage() {
  const caps = await capabilities();
  let list = await datasetList(true);
  const page = h("div", { class: "page stack" });
  const tableBox = h("div");
  let text = "";

  const drawList = () => {
    const q = text.trim().toLowerCase();
    const rows = list.filter(
      (d) => !q || `${d.name} ${d.target || ""} ${d.source?.kind || ""}`.toLowerCase().includes(q),
    );
    mount(
      tableBox,
      table(
        [
          {
            label: "Dataset",
            key: "name",
            render: (d) =>
              h(
                "div",
                null,
                h("a", { href: `#/datasets/${d.id}` }, h("b", null, d.name)),
                d.description ? h("div", { class: "muted small" }, d.description) : null,
              ),
          },
          { label: "Rows", key: "rows", render: (d) => fmt.num(d.rows) },
          { label: "Columns", key: "cols" },
          {
            label: "Target",
            render: (d) =>
              d.target
                ? h("span", null, d.target, " ", badge(d.task || "", "info"))
                : h("span", { class: "muted" }, "none"),
            sort: (d) => d.target || "",
          },
          {
            label: "Source",
            render: (d) =>
              badge(
                d.source?.type === "synthetic"
                  ? `generated: ${d.source.kind}`
                  : d.source?.type || "upload",
                d.source?.type === "derived" ? "info" : "",
              ),
            sortable: false,
          },
          { label: "Size", render: (d) => fmt.bytes(d.bytes), key: "bytes" },
          {
            label: "",
            class: "right nowrap",
            sortable: false,
            render: (d) =>
              h(
                "div",
                { class: "btn-row", style: { justifyContent: "flex-end" } },
                h("a", { class: "btn sm", href: `#/train/train?dataset=${d.id}` }, "Train"),
                h(
                  "button",
                  { class: "btn sm danger", type: "button", onclick: () => remove(d) },
                  "Delete",
                ),
              ),
          },
        ],
        rows,
        {
          empty: empty(
            list.length ? "No datasets match" : "No datasets yet",
            list.length ? "" : "Upload a CSV, paste one, or generate a dataset below.",
          ),
        },
      ),
    );
  };

  async function remove(d) {
    if (
      !(await confirmDialog(
        "Delete dataset",
        `Delete "${d.name}"? Models trained on it keep working, but you can no longer re-run jobs that use it.`,
        { confirmLabel: "Delete", danger: true },
      ))
    )
      return;
    if ((await attempt(() => del(`/datasets/${d.id}`), { ok: "Dataset deleted" })) !== undefined) {
      invalidateCatalogues();
      list = await datasetList(true);
      drawList();
    }
  }

  const search = field("Search", { type: "search", placeholder: "Name, target or generator" });
  search.input.addEventListener("input", () => {
    text = search.get();
    drawList();
  });
  drawList();

  const after = async (meta) => {
    if (meta) navigate(`/datasets/${meta.id}`);
  };
  page.append(
    pageHead(
      "Datasets",
      "Tables of data. Each one is stored once by content, profiled on demand, and used by name in every job.",
    ),
    card(
      null,
      h(
        "div",
        { class: "stack" },
        h("div", { style: { maxWidth: "320px" } }, search.node),
        tableBox,
      ),
      { flat: false },
    ),
    addCard(caps, after),
  );
  return page;
}

function addCard(caps, after) {
  const body = h("div");
  let tab = "upload";
  const draw = () =>
    mount(
      body,
      tab === "upload"
        ? uploadForm(after)
        : tab === "generate"
          ? generateForm(caps, after)
          : pasteForm(after),
    );
  const bar = tabs(
    [
      ["upload", "Upload a CSV file"],
      ["generate", "Generate a dataset"],
      ["paste", "Paste CSV text"],
    ],
    tab,
    (k) => {
      tab = k;
      draw();
    },
  );
  draw();
  return card("Add a dataset", h("div", null, bar, body));
}

function targetFields() {
  const target = field("Target column (optional)", {
    placeholder: "the column to predict",
    hint: "You can set or change this later",
  });
  const task = field("Task", {
    type: "select",
    options: [
      ["", "Detect automatically"],
      ["classification", "Classification"],
      ["regression", "Regression"],
    ],
  });
  return { target, task };
}

function uploadForm(after) {
  const name = field("Name", { placeholder: "customer-churn" });
  const { target, task } = targetFields();
  const delim = field("Delimiter", {
    type: "select",
    options: [
      ["", "Detect automatically"],
      [",", "Comma"],
      [";", "Semicolon"],
      ["\t", "Tab"],
      ["|", "Pipe"],
    ],
  });
  let file = null;
  const label = h(
    "div",
    null,
    h("b", null, "Drop a CSV file here"),
    h("div", { class: "small" }, "or click to choose one. The first row must be column names."),
  );
  const input = h("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", hidden: true });
  const zone = h("div", { class: "dropzone", tabindex: 0, role: "button" }, label);
  const choose = (f) => {
    if (!f) return;
    file = f;
    mount(label, h("b", null, f.name), h("div", { class: "small" }, fmt.bytes(f.size)));
    if (!name.get())
      name.set(
        f.name
          .replace(/\.[^.]+$/, "")
          .replace(/[^\w.-]+/g, "-")
          .slice(0, 60),
      );
  };
  zone.addEventListener("click", () => input.click());
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") input.click();
  });
  zone.addEventListener("dragover", (e) => {
    e.preventDefault();
    zone.classList.add("over");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("over"));
  zone.addEventListener("drop", (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    choose(e.dataTransfer.files[0]);
  });
  input.addEventListener("change", () => choose(input.files[0]));
  const go = h(
    "button",
    {
      class: "btn primary",
      type: "button",
      onclick: async () => {
        if (!file) {
          toast("Choose a file first.", "err");
          return;
        }
        if (!name.get().trim()) {
          toast("Give the dataset a name.", "err");
          return;
        }
        const q = new URLSearchParams({ name: name.get().trim() });
        if (target.get().trim()) q.set("target", target.get().trim());
        if (task.get()) q.set("task", task.get());
        if (delim.get()) q.set("delimiter", delim.get());
        go.disabled = true;
        const meta = await createDataset(async () =>
          api(`/datasets/upload?${q}`, {
            method: "POST",
            body: await file.text(),
            headers: { "Content-Type": "text/csv" },
          }),
        );
        go.disabled = false;
        after(meta);
      },
    },
    "Upload and read",
  );
  return h(
    "div",
    { class: "stack" },
    input,
    zone,
    h("div", { class: "form-grid" }, name.node, target.node, task.node, delim.node),
    h("div", { class: "btn-row" }, go),
  );
}

function pasteForm(after) {
  const name = field("Name", { placeholder: "tiny-example" });
  const { target, task } = targetFields();
  const text = field("CSV text", {
    type: "textarea",
    rows: 9,
    placeholder: "age,income,bought\n34,52000,yes\n29,48000,no",
  });
  return h(
    "div",
    { class: "stack" },
    h("div", { class: "form-grid" }, name.node, target.node, task.node),
    text.node,
    h(
      "div",
      { class: "btn-row" },
      h(
        "button",
        {
          class: "btn primary",
          type: "button",
          onclick: async () => {
            if (!name.get().trim() || !text.get().trim()) {
              toast("A name and some CSV text are both required.", "err");
              return;
            }
            after(
              await createDataset(() =>
                post("/datasets", {
                  name: name.get().trim(),
                  csv: text.get(),
                  target: target.get().trim() || null,
                  task: task.get() || null,
                }),
              ),
            );
          },
        },
        "Create dataset",
      ),
    ),
  );
}

function generateForm(caps, after) {
  const gens = caps.generators;
  let sel = gens[0];
  const picker = h("div", { class: "picker" });
  const params = h("div", { class: "form-grid" });
  const name = field("Name", { value: "" });
  let n;
  let features;
  const drawParams = () => {
    const lim = sel.limits;
    n = field(`Rows (${fmt.num(lim.n[0])} to ${fmt.num(lim.n[1])})`, {
      type: "number",
      value: Math.min(Math.max(500, lim.n[0]), lim.n[1]),
      min: lim.n[0],
      max: lim.n[1],
    });
    features = lim.features
      ? field(`Features (${lim.features[0]} to ${lim.features[1]})`, {
          type: "number",
          value: 8,
          min: lim.features[0],
          max: lim.features[1],
        })
      : null;
    mount(params, n.node, features?.node);
    name.set(`${sel.kind}-${n.get()}`);
    n.input.addEventListener("input", () => name.set(`${sel.kind}-${n.get()}`));
  };
  const drawPicker = () =>
    mount(
      picker,
      gens.map((g) =>
        h(
          "button",
          {
            type: "button",
            class: `opt ${g.kind === sel.kind ? "on" : ""}`,
            onclick: () => {
              sel = g;
              drawPicker();
              drawParams();
            },
          },
          h("b", null, g.kind),
          h("span", null, `${g.task}${g.target ? `, target "${g.target}"` : ""}`),
          h("div", { class: "small muted" }, g.description),
        ),
      ),
    );
  drawPicker();
  drawParams();
  return h(
    "div",
    { class: "stack" },
    h(
      "p",
      { class: "muted" },
      "Synthetic datasets with a known structure, useful for seeing what each algorithm can and cannot learn. They are generated on the service with a fixed seed, so the same settings give the same data.",
    ),
    picker,
    h("div", { class: "form-grid" }, name.node, params.children[0], params.children[1] || ""),
    h(
      "div",
      { class: "btn-row" },
      h(
        "button",
        {
          class: "btn primary",
          type: "button",
          onclick: async () => {
            const p = { n: n.get() };
            if (features) p.features = features.get();
            after(
              await createDataset(() =>
                post("/datasets", {
                  name: name.get().trim(),
                  synth: { kind: sel.kind, params: p },
                }),
              ),
            );
          },
        },
        "Generate",
      ),
    ),
  );
}

// ---------------------------------------------------------------- detail page
export async function datasetDetailPage({ id, query }) {
  let meta = await get(`/datasets/${id}`);
  const page = h("div", { class: "page stack" });
  const body = h("div");
  const head = h("div");
  let tab = query.tab || "preview";

  const drawHead = () =>
    mount(
      head,
      pageHead(
        meta.name,
        `${fmt.num(meta.rows)} rows, ${meta.cols} columns${meta.target ? `, target "${meta.target}" (${meta.task})` : ", no target set"}`,
        [
          h("a", { class: "btn", href: "#/datasets" }, "All datasets"),
          h(
            "button",
            {
              class: "btn",
              type: "button",
              onclick: async () => {
                const res = await attempt(() => api(`/datasets/${id}/download`, { raw: true }));
                if (res) download(`${meta.name}.csv`, await res.blob(), "text/csv");
              },
            },
            "Download CSV",
          ),
          h("a", { class: "btn primary", href: `#/train/train?dataset=${id}` }, "Train on this"),
        ],
      ),
    );

  const draw = () => {
    if (tab === "preview") previewTab();
    else if (tab === "profile") profileTab();
    else if (tab === "charts") datasetChartsTab(meta, body);
    else if (tab === "fixes") dataFixesTab(meta, body);
    else if (tab === "compare") datasetCompareTab(meta, body);
    else if (tab === "prepare") prepareTab();
    else detailsTab();
  };
  const bar = tabs(
    [
      ["preview", "Rows"],
      ["profile", "Profile"],
      ["charts", "Charts"],
      ["fixes", "Suggested fixes"],
      ["prepare", "Prepare"],
      ["compare", "Compare"],
      ["details", "Details"],
    ],
    tab,
    (k) => {
      tab = k;
      draw();
    },
  );

  const cellText = (v) =>
    v === null
      ? h("span", { class: "muted" }, "null")
      : typeof v === "number"
        ? String(Number(v.toFixed(5)))
        : String(v);
  function previewTable(r) {
    const head = h(
      "tr",
      null,
      h("th", null, "#"),
      ...r.columns.map((c) =>
        h(
          "th",
          null,
          c.name,
          " ",
          badge(c.type, TYPE_KIND[c.type]),
          meta.target === c.name ? badge("target", "up") : null,
        ),
      ),
    );
    const rows = r.rows.map((row, i) =>
      h(
        "tr",
        null,
        h("td", { class: "muted" }, r.offset + i + 1),
        ...r.columns.map((c) => h("td", { class: "mono" }, cellText(row[c.name]))),
      ),
    );
    return h("table", { class: "tbl dense" }, h("thead", null, head), h("tbody", null, ...rows));
  }

  // -------- rows
  async function previewTab() {
    const state = { offset: 0, limit: 25 };
    const out = h("div");
    const load = async () => {
      mount(out, h("p", { class: "muted" }, "Reading rows…"));
      try {
        const r = await get(`/datasets/${id}/preview?offset=${state.offset}&limit=${state.limit}`);
        mount(
          out,
          h(
            "div",
            { class: "stack" },
            h(
              "div",
              { class: "row small" },
              h(
                "span",
                { class: "muted grow" },
                `Rows ${r.offset + 1} to ${r.offset + r.rows.length} of ${fmt.num(r.total)}`,
              ),
              h(
                "button",
                {
                  class: "btn sm",
                  type: "button",
                  disabled: !state.offset,
                  onclick: () => {
                    state.offset = Math.max(0, state.offset - state.limit);
                    load();
                  },
                },
                "Previous",
              ),
              h(
                "button",
                {
                  class: "btn sm",
                  type: "button",
                  disabled: state.offset + state.limit >= r.total,
                  onclick: () => {
                    state.offset += state.limit;
                    load();
                  },
                },
                "Next",
              ),
            ),
            h("div", { class: "tbl-wrap card", style: { maxHeight: "480px" } }, previewTable(r)),
          ),
        );
      } catch (e) {
        mount(out, callout("bad", describeError(e)));
      }
    };
    mount(body, out);
    load();
  }

  // -------- profile
  async function profileTab() {
    const target = field("Compare columns against", {
      type: "select",
      value: meta.target || "",
      options: [["", "No target"], ...meta.schema.map((c) => [c.name, c.name])],
    });
    const out = h("div");
    const run = async () => {
      mount(out, h("p", { class: "muted" }, "Profiling every column…"));
      try {
        mount(
          out,
          profileView(
            await get(
              `/datasets/${id}/profile${target.get() ? `?target=${encodeURIComponent(target.get())}` : ""}`,
            ),
          ),
        );
      } catch (e) {
        mount(out, callout("bad", describeError(e)));
      }
    };
    target.input.addEventListener("change", run);
    mount(
      body,
      h("div", { class: "stack" }, h("div", { style: { maxWidth: "300px" } }, target.node), out),
    );
    run();
  }

  function profileView(p) {
    const detail = h("div");
    const cols = p.columns;
    const showCol = (c) => {
      const s = c.stats;
      mount(
        detail,
        card(
          `${c.name}`,
          h(
            "div",
            { class: "stack" },
            h(
              "div",
              { class: "row wrap" },
              badge(c.type, TYPE_KIND[c.type]),
              badge(`${c.unique} distinct`),
              c.missing
                ? badge(`${c.missing} missing (${c.missingPct}%)`, "warn")
                : badge("no missing values", "up"),
            ),
            c.type === "numeric" && s.histogram
              ? histogram({
                  edges: s.histogram.edges,
                  groups: [{ name: c.name, counts: s.histogram.counts }],
                  xLabel: c.name,
                  height: 190,
                })
              : null,
            c.type === "numeric"
              ? kv([
                  ["Mean", fmt.num(s.mean, 4)],
                  ["Std deviation", fmt.num(s.std, 4)],
                  ["Minimum", fmt.num(s.min, 4)],
                  ["5th percentile", fmt.num(s.q05, 4)],
                  ["Median", fmt.num(s.median, 4)],
                  ["95th percentile", fmt.num(s.q95, 4)],
                  ["Maximum", fmt.num(s.max, 4)],
                  ["Skewness", fmt.num(s.skewness, 2)],
                  ["Outliers by IQR", s.outliersIQR],
                  ["Zeros", s.zeros],
                ])
              : null,
            s.top
              ? barChart({
                  items: s.top.map((t) => ({ label: t.value, value: t.count })),
                  title: "Most common values",
                  format: (v) => fmt.num(v),
                })
              : null,
            s.top
              ? kv([
                  [
                    "Entropy",
                    `${fmt.num(s.entropyBits, 2)} bits (${fmt.num(s.normalizedEntropy * 100)}% of maximum)`,
                  ],
                  ["Rare values", s.rare],
                ])
              : null,
          ),
        ),
      );
      detail.scrollIntoView?.({ block: "nearest" });
    };
    const corr = p.correlations;
    const corrKind = field("Correlation", {
      type: "select",
      options: [
        ["pearson", "Pearson (linear)"],
        ["spearman", "Spearman (rank)"],
      ],
    });
    const corrBox = h("div");
    const drawCorr = () =>
      mount(
        corrBox,
        corr.names.length > 1
          ? heatmap({
              rows: corr.names,
              cols: corr.names,
              values: corr[corrKind.get()],
              scale: "div",
              min: -1,
              max: 1,
              format: (v) => v.toFixed(2),
              cell: 52,
            })
          : h("p", { class: "muted" }, "Fewer than two numeric columns."),
      );
    corrKind.input.addEventListener("change", drawCorr);
    drawCorr();
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "cols c3" },
        stat(fmt.num(p.rows), "rows"),
        stat(p.cols, "columns"),
        stat(p.duplicates, "duplicate rows", p.duplicates ? "warnc" : ""),
      ),
      p.warnings.length
        ? card(
            "Data quality",
            table(
              [
                {
                  label: "Level",
                  render: (w) =>
                    badge(
                      w.level,
                      w.level === "high" ? "down" : w.level === "medium" ? "warn" : "info",
                    ),
                },
                { label: "Check", render: (w) => h("code", null, w.code) },
                { label: "Column", key: "column" },
                { label: "What it means", key: "message" },
              ],
              p.warnings,
              { dense: true },
            ),
            { flat: true },
          )
        : callout("good", "No data quality warnings."),
      card(
        "Columns",
        table(
          [
            {
              label: "Column",
              render: (c) =>
                h(
                  "a",
                  {
                    href: "#",
                    onclick: (e) => {
                      e.preventDefault();
                      showCol(c);
                    },
                  },
                  c.name,
                ),
              key: "name",
            },
            { label: "Type", render: (c) => badge(c.type, TYPE_KIND[c.type]) },
            {
              label: "Missing",
              render: (c) => (c.missing ? h("span", { class: "warnc" }, `${c.missingPct}%`) : "0"),
              key: "missingPct",
            },
            { label: "Distinct", key: "unique" },
            {
              label: "Summary",
              sortable: false,
              render: (c) =>
                c.type === "numeric"
                  ? h(
                      "span",
                      { class: "small mono" },
                      `${fmt.num(c.stats.mean, 3)} ± ${fmt.num(c.stats.std, 3)}  [${fmt.num(c.stats.min, 2)}, ${fmt.num(c.stats.max, 2)}]`,
                    )
                  : c.stats.top
                    ? h(
                        "span",
                        { class: "small" },
                        c.stats.top
                          .slice(0, 3)
                          .map((t) => `${t.value} ${Math.round(t.share * 100)}%`)
                          .join(", "),
                      )
                    : "",
            },
            {
              label: "Shape",
              sortable: false,
              render: (c) => (c.stats.histogram ? miniHist(c.stats.histogram.counts) : ""),
            },
          ],
          cols,
          { dense: true },
        ),
        { flat: true },
      ),
      detail,
      p.targetAssociation?.length
        ? card(
            `What relates to "${target_(p)}"`,
            h(
              "div",
              { class: "stack" },
              barList(
                p.targetAssociation.map((t) => ({ label: t.column, value: t.mutualInfoBits })),
                { unit: " bits" },
              ),
              h(
                "p",
                { class: "hint" },
                "Mutual information measures how much knowing the column tells you about the target, in bits. A single column with far more than the others can mean target leakage.",
              ),
            ),
          )
        : null,
      p.correlations.names.length > 1
        ? card(
            "Correlations between numeric columns",
            h(
              "div",
              { class: "stack" },
              h("div", { style: { maxWidth: "240px" } }, corrKind.node),
              corrBox,
              p.correlations.strongPairs.length
                ? h(
                    "div",
                    null,
                    h("h4", null, "Strongly related pairs"),
                    table(
                      [
                        { label: "A", key: "a" },
                        { label: "B", key: "b" },
                        { label: "Pearson", render: (x) => fmt.num(x.pearson, 3) },
                      ],
                      p.correlations.strongPairs,
                      { dense: true },
                    ),
                  )
                : null,
            ),
          )
        : null,
    );
  }
  const target_ = () => meta.target || "target";

  // -------- prepare
  function prepareTab() {
    const ops = [];
    const listBox = h("div", { class: "stack" });
    const colNames = meta.schema.map((c) => c.name);
    const numeric = meta.schema.filter((c) => c.type === "numeric").map((c) => c.name);
    const OPS = {
      drop: {
        label: "Drop columns",
        make: () => {
          const c = columnChips(meta);
          return {
            node: c.node,
            read: () => ({ op: "drop", columns: c.get() }),
            valid: () => c.get().length,
          };
        },
      },
      keep: {
        label: "Keep only some columns",
        make: () => {
          const c = columnChips(meta, { selected: colNames });
          return {
            node: c.node,
            read: () => ({ op: "keep", columns: c.get() }),
            valid: () => c.get().length,
          };
        },
      },
      rename: {
        label: "Rename a column",
        make: () => {
          const a = field("Column", { type: "select", options: colNames });
          const b = field("New name");
          return {
            node: h("div", { class: "form-grid two" }, a.node, b.node),
            read: () => ({ op: "rename", from: a.get(), to: b.get() }),
            valid: () => b.get().trim(),
          };
        },
      },
      dedupe: {
        label: "Remove duplicate rows",
        make: () => ({
          node: h("p", { class: "muted small" }, "Keeps the first copy of every identical row."),
          read: () => ({ op: "dedupe" }),
          valid: () => true,
        }),
      },
      dropna: {
        label: "Drop rows with missing values",
        make: () => {
          const c = columnChips(meta);
          return {
            node: h(
              "div",
              null,
              h(
                "p",
                { class: "muted small" },
                "Pick the columns to check, or none to check every column.",
              ),
              c.node,
            ),
            read: () => ({ op: "dropna", columns: c.get() }),
            valid: () => true,
          };
        },
      },
      sample: {
        label: "Take a random sample",
        make: () => {
          const n = field("Rows to keep", {
            type: "number",
            value: Math.min(500, meta.rows),
            min: 2,
          });
          const s = field("Seed", { value: "sample" });
          return {
            node: h("div", { class: "form-grid two" }, n.node, s.node),
            read: () => ({ op: "sample", n: n.get(), seed: s.get() }),
            valid: () => n.get() >= 2,
          };
        },
      },
      filter: {
        label: "Keep rows that match",
        make: () => {
          const c = field("Column", { type: "select", options: colNames });
          const cmp = field("Condition", {
            type: "select",
            options: [">", "<", ">=", "<=", "==", "!=", "in", "notnull", "isnull"],
          });
          const v = field("Value", { hint: 'For "in", separate values with commas' });
          return {
            node: h("div", { class: "form-grid" }, c.node, cmp.node, v.node),
            read: () => {
              const raw = v.get();
              const isNum = meta.schema.find((x) => x.name === c.get())?.type === "numeric";
              let value = raw;
              if (cmp.get() === "in") value = raw.split(",").map((x) => x.trim());
              else if (isNum && raw !== "" && !Number.isNaN(Number(raw))) value = Number(raw);
              return { op: "filter", column: c.get(), cmp: cmp.get(), value };
            },
            valid: () => true,
          };
        },
      },
      impute: {
        label: "Fill in missing values",
        make: () => {
          const c = field("Column", { type: "select", options: colNames });
          const st = field("With", {
            type: "select",
            options: [
              ["median", "Median (or most common)"],
              ["mean", "Mean"],
              ["constant", "A constant"],
            ],
          });
          const v = field("Constant");
          return {
            node: h("div", { class: "form-grid" }, c.node, st.node, v.node),
            read: () => ({
              op: "impute",
              column: c.get(),
              strategy: st.get(),
              ...(st.get() === "constant" ? { value: v.get() } : {}),
            }),
            valid: () => true,
          };
        },
      },
      transform: {
        label: "Transform a numeric column",
        make: () => {
          const c = field("Column", { type: "select", options: numeric });
          const fn = field("Function", {
            type: "select",
            options: ["log1p", "sqrt", "abs", "square", "zscore", "minmax", "reciprocal"],
          });
          const into = field("Write to a new column", {
            placeholder: "blank replaces the original",
          });
          return {
            node: h("div", { class: "form-grid" }, c.node, fn.node, into.node),
            read: () => ({
              op: "transform",
              column: c.get(),
              fn: fn.get(),
              ...(into.get().trim() ? { into: into.get().trim() } : {}),
            }),
            valid: () => numeric.length > 0,
          };
        },
      },
    };
    const kind = field("Add a step", {
      type: "select",
      options: Object.entries(OPS).map(([k, o]) => [k, o.label]),
    });
    const draft = h("div");
    let current = OPS[kind.get()].make();
    const drawDraft = () => {
      current = OPS[kind.get()].make();
      mount(draft, current.node);
    };
    kind.input.addEventListener("change", drawDraft);
    drawDraft();
    const name = field("Name for the new dataset", { value: `${meta.name}-prepared` });
    const drawSteps = () =>
      mount(
        listBox,
        ops.length
          ? h(
              "ol",
              { style: { margin: 0, paddingLeft: "20px" } },
              ops.map((o, i) =>
                h(
                  "li",
                  { style: { marginBottom: "4px" } },
                  h("code", null, JSON.stringify(o)),
                  " ",
                  h(
                    "button",
                    {
                      class: "btn ghost sm",
                      type: "button",
                      onclick: () => {
                        ops.splice(i, 1);
                        drawSteps();
                      },
                    },
                    "Remove",
                  ),
                ),
              ),
            )
          : h(
              "p",
              { class: "muted" },
              "No steps yet. Steps run in order and create a new dataset; the original is never changed.",
            ),
      );
    drawSteps();
    mount(
      body,
      h(
        "div",
        { class: "split", style: { gridTemplateColumns: "1fr 1fr" } },
        card(
          "Add a step",
          h(
            "div",
            { class: "stack" },
            kind.node,
            draft,
            h(
              "div",
              { class: "btn-row" },
              h(
                "button",
                {
                  class: "btn",
                  type: "button",
                  onclick: () => {
                    if (!current.valid()) {
                      toast("Fill in the step first.", "err");
                      return;
                    }
                    ops.push(current.read());
                    drawSteps();
                    drawDraft();
                  },
                },
                "Add step",
              ),
            ),
          ),
        ),
        card(
          "Steps to run",
          h(
            "div",
            { class: "stack" },
            listBox,
            name.node,
            h(
              "div",
              { class: "btn-row" },
              h(
                "button",
                {
                  class: "btn primary",
                  type: "button",
                  disabled: false,
                  onclick: async () => {
                    if (!ops.length) {
                      toast("Add at least one step.", "err");
                      return;
                    }
                    const m = await createDataset(() =>
                      post(`/datasets/${id}/derive`, { name: name.get().trim(), ops }),
                    );
                    if (m) navigate(`/datasets/${m.id}`);
                  },
                },
                "Create the dataset",
              ),
            ),
          ),
        ),
      ),
    );
  }

  // -------- details
  function detailsTab() {
    const name = field("Name", { value: meta.name });
    const desc = field("Description", { type: "textarea", rows: 3, value: meta.description });
    const target = field("Target column", {
      type: "select",
      value: meta.target || "",
      options: [["", "None"], ...meta.schema.map((c) => [c.name, `${c.name} (${c.type})`])],
    });
    mount(
      body,
      h(
        "div",
        { class: "cols c2" },
        card(
          "Settings",
          h(
            "div",
            { class: "stack" },
            name.node,
            desc.node,
            target.node,
            h(
              "div",
              { class: "btn-row" },
              h(
                "button",
                {
                  class: "btn primary",
                  type: "button",
                  onclick: async () => {
                    const res = await attempt(
                      () =>
                        patch(`/datasets/${id}`, {
                          name: name.get().trim(),
                          description: desc.get(),
                          target: target.get() || null,
                        }),
                      { ok: "Saved" },
                    );
                    if (res) {
                      meta = res;
                      invalidateCatalogues();
                      drawHead();
                      draw();
                    }
                  },
                },
                "Save changes",
              ),
            ),
          ),
        ),
        card(
          "Where it came from",
          h(
            "div",
            { class: "stack" },
            kv([
              ["Identifier", h("code", null, meta.id)],
              ["Version", meta.version],
              ["Created", fmt.time(meta.createdAt)],
              ["Size", fmt.bytes(meta.bytes)],
              ["Content fingerprint", h("code", { class: "small" }, meta.fingerprint.slice(0, 24))],
              [
                "Source",
                meta.source.type === "synthetic"
                  ? `Generated "${meta.source.kind}" ${JSON.stringify(meta.source.params)}`
                  : meta.source.type === "derived"
                    ? "Derived from another dataset"
                    : "Uploaded",
              ],
            ]),
            meta.parent
              ? h(
                  "a",
                  { class: "btn sm", href: `#/datasets/${meta.parent}` },
                  "Open the parent dataset",
                )
              : null,
            meta.source.ops
              ? h("pre", { class: "code" }, JSON.stringify(meta.source.ops, null, 2))
              : null,
          ),
        ),
        card(
          "Columns",
          table(
            [
              { label: "Name", key: "name" },
              { label: "Type", render: (c) => badge(c.type, TYPE_KIND[c.type]) },
            ],
            meta.schema,
            { dense: true },
          ),
          { flat: true },
        ),
      ),
    );
  }

  drawHead();
  page.append(head, bar, body);
  draw();
  void segmented;
  void PALETTE;
  void box;
  void promptDialog;
  return page;
}
