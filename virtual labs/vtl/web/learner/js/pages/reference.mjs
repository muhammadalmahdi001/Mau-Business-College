import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { SHEETS, sheetLabs } from "../data/reference.mjs";
import { copyText, download, toCsv } from "../lib/util.mjs";
import { labName } from "../lib/format.mjs";
import { setQuery } from "../lib/router.mjs";
import { debounce } from "../lib/util.mjs";
import { printNode } from "../components/report.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Reference sheets";
const norm = (s) => String(s).toLowerCase();

const table = (sheet, q) => {
  const rows = q ? sheet.rows.filter((r) => r.some((c) => norm(c).includes(q))) : sheet.rows;
  return {
    rows,
    node: h(
      "div",
      { class: "table-wrap" },
      h(
        "table",
        null,
        h(
          "thead",
          null,
          h(
            "tr",
            null,
            sheet.cols.map((c) => h("th", null, c)),
          ),
        ),
        h(
          "tbody",
          null,
          rows.map((r) =>
            h(
              "tr",
              null,
              r.map((c, i) =>
                h(
                  "td",
                  { class: /^[\d.,−-]+$/.test(c) && i > 0 ? "num" : "" },
                  i === 0 ? h("strong", null, c) : c,
                ),
              ),
            ),
          ),
        ),
      ),
    ),
  };
};

export function render(ctx) {
  const state = { q: ctx.query.q || "", lab: ctx.query.lab || "ALL" };
  const search = h("input", {
    class: "input",
    type: "search",
    value: state.q,
    placeholder: "Search every sheet…",
    "aria-label": "Search reference sheets",
  });
  const labSel = h(
    "select",
    {
      class: "select",
      "aria-label": "Lab",
      onChange: (e) => {
        state.lab = e.target.value;
        sync();
        draw();
      },
    },
    h("option", { value: "ALL" }, "All labs"),
    ...sheetLabs().map((l) => h("option", { value: l, selected: l === state.lab }, labName(l))),
  );
  const out = h("div", { class: "stack" });
  const sync = () =>
    setQuery({
      ...(state.q ? { q: state.q } : {}),
      ...(state.lab !== "ALL" ? { lab: state.lab } : {}),
    });

  function sheetCard(sheet) {
    const q = norm(state.q).trim();
    const titleHit = q && norm(`${sheet.title} ${sheet.intro}`).includes(q);
    const { rows, node } = table(sheet, titleHit ? "" : q);
    if (!rows.length) return null;
    const asText = () =>
      [sheet.title, ...[sheet.cols.join("\t"), ...rows.map((r) => r.join("\t"))]].join("\n");
    return h(
      "section",
      { class: "card", id: `sheet-${sheet.id}` },
      h(
        "div",
        { class: "card-head" },
        h("h2", null, sheet.title),
        h("span", { class: "badge brand" }, sheet.lab.replace(/LAB$/, "")),
        h(
          "button",
          {
            class: "btn sm ghost icon",
            "aria-label": `Copy ${sheet.title}`,
            onClick: async () => {
              (await copyText(asText()))
                ? toastOk("Copied", "Paste it into a note or spreadsheet.")
                : toastFail("Copy failed");
            },
          },
          icon("copy", { size: 14 }),
        ),
        h(
          "button",
          {
            class: "btn sm ghost icon",
            "aria-label": `Download ${sheet.title} as CSV`,
            onClick: () => download(`${sheet.id}.csv`, toCsv([sheet.cols, ...rows]), "text/csv"),
          },
          icon("download", { size: 14 }),
        ),
        h(
          "button",
          {
            class: "btn sm ghost icon",
            "aria-label": `Print ${sheet.title}`,
            onClick: () =>
              printNode(
                h(
                  "article",
                  { class: "report" },
                  h("h1", null, sheet.title),
                  h("p", null, sheet.intro),
                  table(sheet, "").node,
                ),
              ),
          },
          icon("printer", { size: 14 }),
        ),
      ),
      h(
        "div",
        { class: "card-body stack-sm" },
        h("p", { class: "mut-2", style: { margin: 0 } }, sheet.intro),
        node,
      ),
    );
  }

  function draw() {
    const cards = SHEETS.filter((s) => state.lab === "ALL" || s.lab === state.lab)
      .map(sheetCard)
      .filter(Boolean);
    out.replaceChildren(
      ...(cards.length
        ? cards
        : [
            emptyState({
              iconName: "search",
              title: "No sheet matches",
              body: "Try a different word, or choose another lab.",
            }),
          ]),
    );
  }
  search.addEventListener(
    "input",
    debounce(() => {
      state.q = search.value;
      sync();
      draw();
    }, 200),
  );
  draw();
  return h(
    "div",
    { class: "page narrow" },
    pageHead({
      title: "Reference sheets",
      sub: "Quick facts for the labs: sizes, ports, codes, formulas and which test to use.",
    }),
    h("div", { class: "filters" }, search, labSel),
    out,
  );
}
