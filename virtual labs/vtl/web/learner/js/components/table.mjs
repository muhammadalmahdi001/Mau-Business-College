// Sortable, searchable, paginated table used for tabular lab results.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { download, toCsv } from "../lib/util.mjs";

export function cellNode(v) {
  if (v === null || v === undefined) return h("span", { class: "mut" }, "–");
  if (typeof v === "boolean")
    return h("span", { class: ["cell-bool", v ? "t" : "f"] }, v ? "✓" : "✗");
  if (typeof v === "number")
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e6) / 1e6);
  if (typeof v === "object") return h("code", { class: "cell-pre" }, JSON.stringify(v));
  const t = String(v);
  return t.includes("\n") || t.length > 120 ? h("pre", { class: "cell-pre" }, t) : t;
}

const rawOf = (v) =>
  v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : v;

/**
 * dataTable({ columns: [{key,label,num?}], rows: [{…}], pageSize, searchable, name })
 * `columns` defaults to the union of row keys.
 */
export function dataTable({
  columns,
  rows,
  pageSize = 25,
  searchable = true,
  name = "table",
  maxCols = 14,
}) {
  const cols =
    columns ||
    [...new Set(rows.flatMap((r) => Object.keys(r)))]
      .slice(0, maxCols)
      .map((k) => ({ key: k, label: k }));
  const state = { sort: null, dir: 1, q: "", page: 0 };
  const wrap = h("div");
  const body = h("tbody");
  const info = h("span", { class: "small mut" });
  const pager = h("div", { class: "row gap-2" });
  const headRow = h("tr");

  const numeric = (k) =>
    rows.slice(0, 50).every((r) => r[k] === null || r[k] === undefined || typeof r[k] === "number");
  cols.forEach((c) => {
    if (c.num === undefined) c.num = numeric(c.key);
  });

  function filtered() {
    let list = rows;
    if (state.q) {
      const q = state.q.toLowerCase();
      list = list.filter((r) =>
        cols.some((c) => String(rawOf(r[c.key])).toLowerCase().includes(q)),
      );
    }
    if (state.sort) {
      const k = state.sort;
      list = list.slice().sort((a, b) => {
        const x = rawOf(a[k]);
        const y = rawOf(b[k]);
        return (
          (typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true })) * state.dir
        );
      });
    }
    return list;
  }

  function draw() {
    const list = filtered();
    const pages = Math.max(1, Math.ceil(list.length / pageSize));
    state.page = Math.min(state.page, pages - 1);
    const slice = list.slice(state.page * pageSize, (state.page + 1) * pageSize);
    body.replaceChildren(
      ...(slice.length
        ? slice.map((r) =>
            h(
              "tr",
              null,
              cols.map((c) => h("td", { class: c.num ? "num" : "" }, cellNode(r[c.key]))),
            ),
          )
        : [
            h(
              "tr",
              null,
              h("td", { colspan: cols.length, class: "center mut" }, "No matching rows"),
            ),
          ]),
    );
    headRow.replaceChildren(
      ...cols.map((c) =>
        h(
          "th",
          {
            class: c.num ? "num" : "",
            dataset: { sort: c.key },
            tabindex: 0,
            "aria-sort":
              state.sort === c.key ? (state.dir > 0 ? "ascending" : "descending") : "none",
            onClick: () => sortBy(c.key),
            onKeydown: (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                sortBy(c.key);
              }
            },
          },
          c.label,
          state.sort === c.key && h("span", { class: "arrow" }, state.dir > 0 ? "▲" : "▼"),
        ),
      ),
    );
    info.textContent = `${list.length} row${list.length === 1 ? "" : "s"}${list.length !== rows.length ? ` of ${rows.length}` : ""}`;
    pager.replaceChildren(
      ...(pages > 1
        ? [
            h(
              "button",
              {
                class: "btn sm",
                disabled: state.page === 0,
                onClick: () => {
                  state.page--;
                  draw();
                },
              },
              icon("chevron-left", { size: 14 }),
              "Prev",
            ),
            h("span", { class: "small" }, `Page ${state.page + 1} of ${pages}`),
            h(
              "button",
              {
                class: "btn sm",
                disabled: state.page >= pages - 1,
                onClick: () => {
                  state.page++;
                  draw();
                },
              },
              "Next",
              icon("chevron-right", { size: 14 }),
            ),
          ]
        : []),
    );
  }
  function sortBy(k) {
    if (state.sort === k) state.dir = -state.dir;
    else {
      state.sort = k;
      state.dir = 1;
    }
    draw();
  }
  const exportCsv = () =>
    download(
      `${name}.csv`,
      toCsv([cols.map((c) => c.label), ...filtered().map((r) => cols.map((c) => r[c.key]))]),
      "text/csv",
    );

  wrap.append(
    h(
      "div",
      { class: "table-tools" },
      searchable &&
        rows.length > 8 &&
        h("input", {
          class: "input",
          type: "search",
          placeholder: "Filter rows…",
          "aria-label": "Filter rows",
          onInput: (e) => {
            state.q = e.target.value;
            state.page = 0;
            draw();
          },
        }),
      info,
      h("span", { class: "spacer" }),
      h(
        "button",
        { class: "btn sm", onClick: exportCsv, title: "Download these rows as CSV" },
        icon("download", { size: 14 }),
        "CSV",
      ),
    ),
    h("div", { class: "table-wrap" }, h("table", null, h("thead", null, headRow), body)),
    h("div", { class: "row mt-2" }, pager),
  );
  draw();
  return wrap;
}

/** Plain table from an array of arrays (e.g. a matrix) with optional row/column labels. */
export function matrixTable(matrix, { colLabels, rowLabels } = {}) {
  return h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      null,
      colLabels &&
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            rowLabels && h("th"),
            colLabels.map((c) => h("th", null, String(c))),
          ),
        ),
      h(
        "tbody",
        null,
        matrix.map((r, i) =>
          h(
            "tr",
            null,
            rowLabels && h("th", null, String(rowLabels[i] ?? "")),
            r.map((v) => h("td", { class: typeof v === "number" ? "num" : "" }, cellNode(v))),
          ),
        ),
      ),
    ),
  );
}
