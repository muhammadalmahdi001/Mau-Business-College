// Score a CSV file with a registered model, in the browser: map columns to the model's inputs, send rows in batches,
// show the predictions, and download the scored file.
import {
  h,
  post,
  mount,
  field,
  badge,
  callout,
  card,
  table,
  fmt,
  download,
  describeError,
  ApiError,
  toast,
  kv,
} from "./kit.js";
import { parseCsv, toCsv } from "./csv.js";
import { barChart } from "./charts.js";
import { metricFmt } from "./forms.js";

const BATCH = 200;
const MAX_ROWS = 20000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Convert one CSV cell into the type the model input expects. Empty cells become null so the service treats them as missing. */
function convert(raw, input) {
  const text = (raw ?? "").trim();
  if (text === "") return null;
  if (input.kind === "numeric") {
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  if (input.kind === "boolean") return /^(true|yes|1|y)$/i.test(text);
  return text;
}

export function scoreCsvCard({ name, schema, versions }) {
  const out = h("div", { class: "stack" });
  const version = field("Which version", {
    type: "select",
    options: [
      ["", "Whatever routing says"],
      ...versions.map((v, i) => [String(i + 1), `v${i + 1} (${v.stage || "none"})`]),
    ],
  });
  const input = h("input", {
    type: "file",
    accept: ".csv,.tsv,.txt,text/csv",
    hidden: true,
    onchange: (e) => load(e.target.files[0]),
  });
  const pick = h(
    "button",
    { class: "btn", type: "button", onclick: () => input.click() },
    "Choose a CSV file",
  );

  async function load(file) {
    if (!file) return;
    const text = await file.text();
    const { header, rows, delimiter } = parseCsv(text);
    if (!rows.length) {
      mount(out, callout("bad", "That file has no data rows."));
      return;
    }
    if (rows.length > MAX_ROWS) {
      mount(
        out,
        callout(
          "bad",
          `That file has ${fmt.num(rows.length)} rows. Score at most ${fmt.num(MAX_ROWS)} at a time here, or use Evaluate, then Score a dataset, for larger files.`,
        ),
      );
      return;
    }

    const wanted = schema.inputs.map((i) => i.name);
    const matched = wanted.filter((n) => header.includes(n));
    const missing = wanted.filter((n) => !header.includes(n));
    const extra = header.filter((n) => !wanted.includes(n));
    const preview = rows.slice(0, 3);

    const run = h(
      "button",
      {
        class: "btn primary",
        type: "button",
        disabled: !matched.length,
        onclick: () => score(header, rows),
      },
      `Score ${fmt.num(rows.length)} rows`,
    );
    mount(
      out,
      h(
        "div",
        { class: "stack" },
        callout(
          missing.length ? "warn" : "good",
          h(
            "b",
            null,
            `${file.name}: ${fmt.num(rows.length)} rows, delimiter ${JSON.stringify(delimiter)}. `,
          ),
          `${matched.length} of the model's ${wanted.length} input columns are present.`,
          missing.length ? ` Missing and treated as empty: ${missing.join(", ")}.` : "",
        ),
        extra.length
          ? h(
              "p",
              { class: "hint" },
              `Columns the model does not use and will carry through to the output: ${extra.join(", ")}.`,
            )
          : null,
        table(
          header.map((hname, idx) => ({ label: hname, render: (r) => r[idx] ?? "" })),
          preview,
          { dense: true },
        ),
        h("div", { class: "btn-row" }, run),
        h("div", { id: "score-status" }),
      ),
    );
  }

  async function score(header, rows) {
    const status = out.querySelector("#score-status");
    const results = [];
    const regression = schema.task === "regression";
    try {
      for (let start = 0; start < rows.length; start += BATCH) {
        const chunk = rows.slice(start, start + BATCH);
        const records = chunk.map((r) =>
          Object.fromEntries(
            schema.inputs.map((inp) => [inp.name, convert(r[header.indexOf(inp.name)], inp)]),
          ),
        );
        mount(
          status,
          h(
            "div",
            { class: "jobbar" },
            h(
              "div",
              { class: "meter run grow" },
              h("i", { style: { width: `${Math.round((start / rows.length) * 100)}%` } }),
            ),
            h(
              "span",
              { class: "small muted" },
              `${fmt.num(Math.min(rows.length, start + BATCH))} of ${fmt.num(rows.length)}`,
            ),
          ),
        );
        const body = { records };
        if (version.get()) body.version = Number(version.get());
        let response = null;
        for (let attempt = 0; attempt < 6 && !response; attempt += 1) {
          try {
            response = await post(`/models/${encodeURIComponent(name)}/predict`, body);
          } catch (e) {
            if (e instanceof ApiError && e.status === 429) {
              await sleep(1200 * (attempt + 1));
              continue;
            }
            throw e;
          }
        }
        if (!response)
          throw new Error(
            "The model kept refusing requests because of its rate limit. Try again in a moment.",
          );
        results.push(...response.predictions);
      }
      mount(status, summary(header, rows, results, regression));
    } catch (e) {
      mount(
        status,
        callout(
          "bad",
          h("b", null, `Stopped after ${fmt.num(results.length)} rows. `),
          describeError(e),
        ),
      );
    }
  }

  function summary(header, rows, preds, regression) {
    const outHeader = [
      ...header,
      regression ? "prediction" : "predicted_label",
      ...(regression ? ["interval_low", "interval_high"] : ["confidence"]),
    ];
    const outRows = rows.map((r, i) => {
      const p = preds[i];
      return [
        ...r,
        ...(regression
          ? [p.value, p.interval?.[0] ?? "", p.interval?.[1] ?? ""]
          : [p.label, Math.min(1, p.confidence).toFixed(4)]),
      ];
    });
    const counts = new Map();
    if (!regression)
      for (const p of preds) counts.set(String(p.label), (counts.get(String(p.label)) || 0) + 1);
    const values = regression ? preds.map((p) => p.value) : [];
    return h(
      "div",
      { class: "stack" },
      callout(
        "good",
        h("b", null, `Scored ${fmt.num(preds.length)} rows. `),
        "Nothing was stored: the file stays in your browser and the predictions are only in this page until you download them.",
      ),
      regression
        ? kv([
            ["Mean prediction", metricFmt(values.reduce((s, v) => s + v, 0) / values.length)],
            ["Smallest", metricFmt(Math.min(...values))],
            ["Largest", metricFmt(Math.max(...values))],
          ])
        : barChart({
            items: [...counts.entries()]
              .sort((a, b) => b[1] - a[1])
              .map(([label, value]) => ({ label, value })),
            format: (v) => `${fmt.num(v)} rows`,
            title: "Predicted classes",
          }),
      !regression
        ? kv([
            [
              "Average confidence",
              `${((preds.reduce((s, p) => s + Math.min(1, p.confidence), 0) / preds.length) * 100).toFixed(1)}%`,
            ],
            ["Rows under 60% confidence", fmt.num(preds.filter((p) => p.confidence < 0.6).length)],
          ])
        : null,
      table(
        outHeader.map((hname, idx) => ({ label: hname, render: (r) => String(r[idx] ?? "") })),
        outRows.slice(0, 50),
        { dense: true },
      ),
      outRows.length > 50
        ? h(
            "p",
            { class: "hint" },
            `Showing the first 50 of ${fmt.num(outRows.length)} scored rows. The download has them all.`,
          )
        : null,
      h(
        "div",
        { class: "btn-row" },
        h(
          "button",
          {
            class: "btn primary",
            type: "button",
            onclick: () => {
              download(`${name}-scored.csv`, toCsv(outHeader, outRows), "text/csv");
              toast("Downloaded", "good");
            },
          },
          "Download scored CSV",
        ),
      ),
    );
  }

  return card(
    "Score a CSV file",
    h(
      "div",
      { class: "stack" },
      h(
        "p",
        { class: "hint" },
        "Rows are matched to the model's inputs by column name. The file is read in your browser and sent to the model in batches.",
      ),
      h(
        "div",
        { class: "form-grid two", style: { alignItems: "end" } },
        version.node,
        h("div", null, input, pick),
      ),
      out,
    ),
  );
}
