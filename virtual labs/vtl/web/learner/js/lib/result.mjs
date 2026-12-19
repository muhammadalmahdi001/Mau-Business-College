// Renders whatever a feature returns: SVG diagrams, tables, key/value summaries, nested sections,
// long text and a JSON tree, with copy/download. Rendering is generic because 400 features return
// 400 different shapes; the rules below cover every shape seen in the register.
import { h } from "./dom.mjs";
import { icon } from "./icons.mjs";
import { safeSvg, svgToString } from "./sanitize.mjs";
import { copyText, download, isObj } from "./util.mjs";
import { dataTable, matrixTable, cellNode } from "../components/table.mjs";
import { ok as toastOk, fail as toastFail } from "./toast.mjs";

const MAX_DEPTH = 4;
const PASS_WORDS = /^(pass|passed|ok|valid|true|yes|compliant|competent|authentic|success)$/i;
const FAIL_WORDS = /^(fail|failed|invalid|false|no|non-compliant|not yet competent|error)$/i;

const isScalar = (v) => v === null || ["string", "number", "boolean"].includes(typeof v);
const isRows = (v) => Array.isArray(v) && v.length > 0 && v.every(isObj);
const isMatrix = (v) =>
  Array.isArray(v) && v.length > 0 && v.every((r) => Array.isArray(r) && r.every(isScalar));
const isScalarList = (v) => Array.isArray(v) && v.every(isScalar);

function scalarText(v) {
  if (v === null || v === undefined) return "–";
  if (typeof v === "number")
    return Number.isInteger(v) ? v.toLocaleString("en-KE") : String(Math.round(v * 1e6) / 1e6);
  return String(v);
}

function kvTile(k, v) {
  let cls = "";
  if (typeof v === "boolean") cls = v ? "ok" : "bad";
  else if (typeof v === "string" && PASS_WORDS.test(v.trim())) cls = "ok";
  else if (typeof v === "string" && FAIL_WORDS.test(v.trim())) cls = "bad";
  return h(
    "div",
    { class: ["kv", cls] },
    h("div", { class: "k" }, k),
    h("div", { class: "v" }, typeof v === "boolean" ? (v ? "✓ yes" : "✗ no") : scalarText(v)),
  );
}

/** Collapsible JSON tree for anything we choose not to lay out. */
export function jsonTree(value, { open = 1, depth = 0 } = {}) {
  const leaf = (v) => {
    if (typeof v === "string") return h("span", { class: "js" }, JSON.stringify(v));
    if (typeof v === "number") return h("span", { class: "jn" }, String(v));
    if (typeof v === "boolean" || v === null) return h("span", { class: "jb" }, String(v));
    return String(v);
  };
  if (isScalar(value))
    return h("div", { class: "json-tree" }, h("div", { class: "leaf" }, leaf(value)));
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v])
    : Object.entries(value);
  const root = h("div", { class: depth === 0 ? "json-tree" : "" });
  for (const [k, v] of entries.slice(0, 500)) {
    if (isScalar(v))
      root.append(h("div", { class: "leaf" }, h("span", { class: "jk" }, `${k}: `), leaf(v)));
    else {
      const n = Array.isArray(v) ? v.length : Object.keys(v).length;
      root.append(
        h(
          "details",
          { open: depth < open },
          h(
            "summary",
            null,
            h("span", { class: "jk" }, k),
            h("span", { class: "mut" }, Array.isArray(v) ? ` [${n}]` : ` {${n}}`),
          ),
          jsonTree(v, { open, depth: depth + 1 }),
        ),
      );
    }
  }
  if (entries.length > 500)
    root.append(h("div", { class: "leaf mut" }, `… ${entries.length - 500} more`));
  return root;
}

function svgBlock(markup, name) {
  const clean = safeSvg(markup);
  if (!clean)
    return h(
      "div",
      { class: "callout warn" },
      h("strong", null, "Diagram not shown"),
      "The diagram could not be displayed safely.",
    );
  const dl = () => {
    download(`${name}.svg`, svgToString(clean), "image/svg+xml");
  };
  return h(
    "div",
    null,
    h("div", { class: "svg-frame" }, clean),
    h(
      "div",
      { class: "row mt-2" },
      h("button", { class: "btn sm", onClick: dl }, icon("download", { size: 14 }), "Download SVG"),
    ),
  );
}

function longText(t) {
  return h("pre", null, t);
}

function renderValue(key, v, depth, name) {
  if (isScalar(v))
    return h(
      "div",
      null,
      typeof v === "string" && (v.includes("\n") || v.length > 140) ? longText(v) : cellNode(v),
    );
  if (typeof v === "object" && !Array.isArray(v) && typeof v.svg === "string") {
    const { svg, ...rest } = v;
    return h(
      "div",
      null,
      svgBlock(svg, `${name}-${key}`),
      Object.keys(rest).length ? renderObject(rest, depth + 1, name) : null,
    );
  }
  if (isRows(v)) return dataTable({ rows: v, name: `${name}-${key}`, pageSize: 20 });
  if (isMatrix(v) && v.length) return matrixTable(v);
  if (isScalarList(v))
    return v.length <= 40 && v.every((x) => String(x).length < 60)
      ? h(
          "div",
          { class: "chips" },
          v.map((x) => h("span", { class: "tag" }, scalarText(x))),
        )
      : longText(v.map(scalarText).join("\n"));
  if (Array.isArray(v) && v.length === 0) return h("span", { class: "mut" }, "none");
  if (depth >= MAX_DEPTH) return jsonTree(v);
  return renderObject(v, depth + 1, name);
}

function renderObject(obj, depth, name) {
  const entries = Array.isArray(obj) ? obj.map((v, i) => [`#${i + 1}`, v]) : Object.entries(obj);
  const scalars = entries.filter(
    ([, v]) => isScalar(v) && !(typeof v === "string" && (v.includes("\n") || v.length > 140)),
  );
  const rest = entries
    .filter(([k, v]) => !scalars.some(([k2]) => k2 === k) || false)
    .filter(
      ([, v]) => !isScalar(v) || (typeof v === "string" && (v.includes("\n") || v.length > 140)),
    );
  const out = h("div");
  if (scalars.length)
    out.append(
      h(
        "div",
        { class: "kv-grid result-section" },
        scalars.map(([k, v]) => kvTile(k, v)),
      ),
    );
  for (const [k, v] of rest) {
    const heavy = (isRows(v) && v.length > 12) || depth > 1;
    const body = renderValue(k, v, depth, name);
    out.append(
      depth >= 1 && heavy
        ? h(
            "details",
            { class: "result-section", open: !(isRows(v) && v.length > 30) },
            h("summary", null, k),
            body,
          )
        : h("div", { class: "result-section" }, h("h4", null, k), body),
    );
  }
  return out;
}

/**
 * renderResult(result, { name }) → Node with Formatted/JSON toggle, copy and download.
 */
export function renderResult(result, { name = "result" } = {}) {
  const formatted = h("div");
  const json = h("div", { hidden: true });
  const text = JSON.stringify(result, null, 2);
  try {
    if (isScalar(result))
      formatted.append(h("div", { class: "kv-grid" }, kvTile("result", result)));
    else if (Array.isArray(result))
      formatted.append(
        isRows(result)
          ? dataTable({ rows: result, name })
          : isMatrix(result)
            ? matrixTable(result)
            : jsonTree(result),
      );
    else if (typeof result.svg === "string")
      formatted.append(renderValue("diagram", result, 0, name));
    else formatted.append(renderObject(result, 0, name));
  } catch (e) {
    formatted.append(
      h(
        "div",
        { class: "callout warn" },
        "Could not lay this result out; showing the raw data instead.",
      ),
      jsonTree(result),
    );
  }
  json.append(h("pre", null, text));
  const btnF = h(
    "button",
    { class: "btn sm", "aria-pressed": "true", onClick: () => show(true) },
    "Formatted",
  );
  const btnJ = h(
    "button",
    { class: "btn sm", "aria-pressed": "false", onClick: () => show(false) },
    "JSON",
  );
  function show(fmt) {
    formatted.hidden = !fmt;
    json.hidden = fmt;
    btnF.setAttribute("aria-pressed", String(fmt));
    btnJ.setAttribute("aria-pressed", String(!fmt));
  }
  const tools = h(
    "div",
    { class: "row mb-3" },
    h("div", { class: "btn-group" }, btnF, btnJ),
    h("span", { class: "spacer" }),
    h(
      "button",
      {
        class: "btn sm",
        onClick: async () => {
          (await copyText(text))
            ? toastOk("Result copied")
            : toastFail("Copy failed", "Your browser blocked clipboard access.");
        },
      },
      icon("copy", { size: 14 }),
      "Copy",
    ),
    h(
      "button",
      { class: "btn sm", onClick: () => download(`${name}.json`, text, "application/json") },
      icon("download", { size: 14 }),
      "JSON",
    ),
  );
  return h("div", { class: "result" }, tools, formatted, json);
}

/**
 * Static, print-friendly rendering of a result: every table row, no toolbars or paging.
 * Used by the lab report builder. Very large tables are capped with a visible note.
 */
export function renderStatic(result, { depth = 0, maxRows = 200 } = {}) {
  if (isScalar(result)) return h("div", { class: "kv-grid" }, kvTile("result", result));
  if (isRows(result)) {
    const cols = [...new Set(result.flatMap((r) => Object.keys(r)))].slice(0, 12);
    return h(
      "div",
      null,
      h(
        "table",
        null,
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            cols.map((c) => h("th", null, c)),
          ),
        ),
        h(
          "tbody",
          null,
          result.slice(0, maxRows).map((r) =>
            h(
              "tr",
              null,
              cols.map((c) => h("td", null, cellNode(r[c]))),
            ),
          ),
        ),
      ),
      result.length > maxRows
        ? h("p", { class: "small" }, `Showing the first ${maxRows} of ${result.length} rows.`)
        : null,
    );
  }
  if (isMatrix(result))
    return h(
      "table",
      null,
      h(
        "tbody",
        null,
        result.slice(0, maxRows).map((r) =>
          h(
            "tr",
            null,
            r.map((v) => h("td", null, cellNode(v))),
          ),
        ),
      ),
    );
  if (Array.isArray(result))
    return isScalarList(result)
      ? h("p", null, result.map(scalarText).join(", "))
      : h("pre", null, JSON.stringify(result, null, 2));
  if (depth >= MAX_DEPTH) return h("pre", null, JSON.stringify(result, null, 2));
  const out = h("div");
  const scalars = Object.entries(result).filter(
    ([, v]) => isScalar(v) && !(typeof v === "string" && (v.includes("\n") || v.length > 140)),
  );
  if (scalars.length)
    out.append(
      h(
        "div",
        { class: "kv-grid" },
        scalars.map(([k, v]) => kvTile(k, v)),
      ),
    );
  for (const [k, v] of Object.entries(result)) {
    if (scalars.some(([sk]) => sk === k)) continue;
    let body;
    if (typeof v === "string" && !v.trim().startsWith("<svg")) body = h("pre", null, v);
    else if (typeof v === "string") body = svgOrNote(v);
    else if (v && typeof v === "object" && !Array.isArray(v) && typeof v.svg === "string")
      body = h(
        "div",
        null,
        svgOrNote(v.svg),
        renderStatic(Object.fromEntries(Object.entries(v).filter(([kk]) => kk !== "svg")), {
          depth: depth + 1,
          maxRows,
        }),
      );
    else body = renderStatic(v, { depth: depth + 1, maxRows });
    out.append(h("div", { class: "result-section" }, h("h4", null, k), body));
  }
  if (typeof result.svg === "string" && scalars.every(([k]) => k !== "svg")) {
    /* handled above as a string section */
  }
  return out;
}

function svgOrNote(markup) {
  const clean = safeSvg(markup);
  return clean
    ? h("div", { class: "svg-frame" }, clean)
    : h("p", { class: "small" }, "(diagram omitted)");
}
