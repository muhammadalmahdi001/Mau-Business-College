// Turns whatever an exercise returns into readable sections: figures, key numbers, tables, lists and plain notes.
// It never prints codes or raw data by default; staff can open the raw data from the exercise page.
import { html, raw, esc } from "./html.js";
import { humanize, fmtNumber } from "./labels.js";

let T = (t) => t;
export const setTextFilter = (f) => {
  T = f;
};
export const filterText = (t) => T(t);
const isRec = (x) => x && typeof x === "object" && !Array.isArray(x);
const NOTE =
  /^(note|notes|guidance|advice|warning|warnings|explanation|hint|hints|recommendation|recommendations|interpretation|verdict|conclusion|message|reason)$/i;
const WARN = /^(warning|warnings)$/i;
const isShort = (v) =>
  v === null ||
  typeof v === "number" ||
  typeof v === "boolean" ||
  (typeof v === "string" && v.length <= 60 && !v.includes("\n"));

/** Makes a figure from the lab safe to show: no scripts, no outside links, and styles turned into attributes (the page forbids inline styles). */
export function cleanSvg(text) {
  let doc;
  try {
    doc = new DOMParser().parseFromString(String(text), "image/svg+xml");
  } catch {
    return null;
  }
  const svg = doc.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) return null;
  const STYLE_OK = new Set([
    "fill",
    "stroke",
    "stroke-width",
    "stroke-dasharray",
    "stroke-linecap",
    "stroke-linejoin",
    "opacity",
    "fill-opacity",
    "stroke-opacity",
    "font-size",
    "font-family",
    "font-weight",
    "text-anchor",
    "dominant-baseline",
  ]);
  for (const el of [...svg.querySelectorAll("*")]) {
    if (
      /^(script|foreignobject|iframe|object|embed|style|link|image|animate|set)$/i.test(
        el.localName,
      )
    ) {
      el.remove();
      continue;
    }
    for (const a of [...el.attributes]) {
      const n = a.name.toLowerCase();
      if (n.startsWith("on")) el.removeAttribute(a.name);
      else if ((n === "href" || n === "xlink:href") && !a.value.startsWith("#"))
        el.removeAttribute(a.name);
      else if (n === "style") {
        for (const decl of a.value.split(";")) {
          const [k, ...v] = decl.split(":");
          const key = (k || "").trim().toLowerCase(),
            val = v.join(":").trim();
          if (STYLE_OK.has(key) && val && !/url\(/i.test(val)) el.setAttribute(key, val);
        }
        el.removeAttribute("style");
      }
    }
  }
  const w = svg.getAttribute("width"),
    h = svg.getAttribute("height");
  if (!svg.getAttribute("viewBox") && w && h && !/%/.test(w + h))
    svg.setAttribute("viewBox", `0 0 ${parseFloat(w)} ${parseFloat(h)}`);
  svg.removeAttribute("width");
  svg.removeAttribute("height");
  svg.setAttribute("role", "img");
  svg.setAttribute("focusable", "false");
  return new XMLSerializer().serializeToString(svg);
}

const val = (v) => {
  if (v === null || v === undefined) return html`<span class="muted">—</span>`;
  if (typeof v === "number")
    return html`<span class="amt ${v < 0 ? "neg" : v === 0 ? "zero" : ""}">${fmtNumber(v)}</span>`;
  if (typeof v === "boolean")
    return html`<span class="check ${v ? "ok" : "bad"}">${v ? "Yes" : "No"}</span>`;
  return T(String(v));
};
const brief = (o) =>
  Object.entries(o)
    .slice(0, 4)
    .map(
      ([k, x]) =>
        `${humanize(k)}: ${isShort(x) ? (typeof x === "number" ? fmtNumber(x) : x === null ? "—" : String(x)) : "…"}`,
    )
    .join(", ") + (Object.keys(o).length > 4 ? ", …" : "");
function cell(v) {
  if (Array.isArray(v))
    return v.every((x) => isShort(x) && x !== null) && v.length <= 10
      ? v.map((x) => (typeof x === "number" ? fmtNumber(x) : T(String(x)))).join(", ")
      : `${v.length.toLocaleString()} items`;
  if (isRec(v)) return brief(v);
  return val(v);
}
function recordsTable(rows) {
  const cols = [...new Set(rows.flatMap(Object.keys))].slice(0, 10),
    numeric = (c) =>
      rows.every((r) => r[c] === undefined || r[c] === null || typeof r[c] === "number");
  return html`<div class="table-wrap" role="region" tabindex="0" aria-label="Table, scrollable">
      <table>
        <thead>
          <tr>
            ${cols.map(
              (c) => html`<th scope="col" class="${numeric(c) ? "num" : ""}">${humanize(c)}</th>`,
            )}
          </tr>
        </thead>
        <tbody>
          ${rows.slice(0, 200).map(
            (r) =>
              html`<tr>
                ${cols.map((c) => html`<td class="${numeric(c) ? "num" : ""}">${cell(r[c])}</td>`)}
              </tr>`,
          )}
        </tbody>
      </table>
    </div>
    ${rows.length > 200
      ? html`<p class="hint">Showing the first 200 of ${rows.length.toLocaleString()} rows.</p>`
      : ""}`;
}
const matrixTable = (m) =>
  html`<div class="table-wrap" role="region" tabindex="0" aria-label="Table, scrollable">
    <table>
      <thead>
        <tr>
          <th scope="col"></th>
          ${(m[0] || []).map((_, j) => html`<th scope="col" class="num">${j + 1}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${m.slice(0, 100).map(
          (r, i) =>
            html`<tr>
              <th scope="row">${i + 1}</th>
              ${r.map((x) => html`<td class="num">${cell(x)}</td>`)}
            </tr>`,
        )}
      </tbody>
    </table>
  </div>`;

function list(arr) {
  if (!arr.length) return html`<p class="table-empty">None.</p>`;
  if (arr.every(isRec)) return recordsTable(arr);
  if (arr.every(Array.isArray))
    return arr.every((g) => g.every((x) => typeof x === "string"))
      ? html`<ul class="plain groups">
          ${arr.slice(0, 60).map(
            (g, i) =>
              html`<li>
                <strong>Group ${i + 1}</strong>
                <ul class="chips">
                  ${g.slice(0, 60).map((x) => html`<li>${x}</li>`)}
                </ul>
              </li>`,
          )}
        </ul>`
      : matrixTable(arr);
  if (arr.every((x) => isShort(x) && String(x).length <= 40))
    return html`<ul class="chips">
        ${arr
          .slice(0, 80)
          .map(
            (x) =>
              html`<li>
                ${typeof x === "number" ? fmtNumber(x) : x === null ? "—" : T(String(x))}
              </li>`,
          )}
      </ul>
      ${arr.length > 80
        ? html`<p class="hint">…and ${(arr.length - 80).toLocaleString()} more.</p>`
        : ""}`;
  return html`<ul class="plain">
    ${arr.slice(0, 60).map((x) => html`<li>${cell(x)}</li>`)}
  </ul>`;
}
function scalars(entries) {
  const tiles =
    entries.length <= 12 &&
    entries.every(
      ([, v]) =>
        v === null || typeof v === "number" || typeof v === "boolean" || String(v).length <= 18,
    );
  return tiles
    ? html`<dl class="stats">
        ${entries.map(
          ([k, v]) =>
            html`<div class="stat">
              <dt>${humanize(k)}</dt>
              <dd>${val(v)}</dd>
            </div>`,
        )}
      </dl>`
    : html`<dl class="kv">
        ${entries.map(
          ([k, v]) =>
            html`<div>
              <dt>${humanize(k)}</dt>
              <dd>${val(v)}</dd>
            </div>`,
        )}
      </dl>`;
}
function blockBody(v, depth) {
  if (Array.isArray(v)) return list(v);
  if (isRec(v))
    return depth >= 3
      ? html`<details>
          <summary>View details</summary>
          <pre class="code-block">${JSON.stringify(v, null, 2)}</pre>
        </details>`
      : fields(v, depth + 1);
  if (typeof v === "string") return html`<div class="evidence-text">${T(v)}</div>`;
  return html`<p>${val(v)}</p>`;
}
function fields(o, depth, skip = new Set()) {
  const entries = Object.entries(o).filter(([k]) => !skip.has(k));
  const notes = entries.filter(
    ([k, v]) =>
      NOTE.test(k) &&
      ((typeof v === "string" && v) ||
        (Array.isArray(v) && v.length && v.every((x) => typeof x === "string"))),
  );
  const rest = entries.filter((e) => !notes.includes(e)),
    short = rest.filter(([, v]) => isShort(v)),
    long = rest.filter(([, v]) => !isShort(v));
  const head = (t) => (depth === 0 ? html`<h2>${t}</h2>` : html`<h3>${t}</h3>`);
  return html`${short.length ? scalars(short) : ""}${notes.map(
    ([k, v]) =>
      html`<div class="notice notice-${WARN.test(k) ? "warn" : "info"}">
        ${(Array.isArray(v) ? v : [v]).map((t) => html`<p>${T(t)}</p>`)}
      </div>`,
  )}${long.map(([k, v]) =>
    depth === 0
      ? html`<section class="panel result-block">
          <h2>${humanize(k)}</h2>
          ${blockBody(v, depth)}
        </section>`
      : html`<div class="subblock">${head(humanize(k))}${blockBody(v, depth)}</div>`,
  )}`;
}

/** @param {unknown} result  @param {{skip?: Set<string>}} [opts] */
export function renderResult(result, { skip = new Set() } = {}) {
  if (result === null || typeof result !== "object")
    return html`<div class="evidence-text">${String(result ?? "")}</div>`;
  if (Array.isArray(result))
    return html`<section class="panel result-block">
      <h2>Results</h2>
      ${list(result)}
    </section>`;
  const { svg, ...rest } = result;
  const fig = typeof svg === "string" ? cleanSvg(svg) : null;
  return html`${fig ? html`<figure class="chart result-figure">${raw(fig)}</figure>` : ""}${fields(
    rest,
    0,
    skip,
  )}`;
}
export { val as inlineValue, cell as inlineCell, recordsTable, list as renderList };
