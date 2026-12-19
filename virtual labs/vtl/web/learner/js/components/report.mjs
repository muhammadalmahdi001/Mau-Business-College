// Lab report builder: turns one run into a short, printable report the learner can edit, print,
// download as Markdown or HTML, or save to their portfolio as evidence.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { openModal } from "../lib/modal.mjs";
import { renderStatic } from "../lib/result.mjs";
import { download } from "../lib/util.mjs";
import { dateTime, labName, localDay } from "../lib/format.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";

const STYLE =
  "body{font:14px/1.5 system-ui,sans-serif;max-width:820px;margin:24px auto;padding:0 16px;color:#111}h1{font-size:22px}h2{font-size:15px;margin:18px 0 4px;border-bottom:1px solid #bbb}table{border-collapse:collapse;width:100%;font-size:13px}th,td{border:1px solid #ccc;padding:4px 8px;text-align:left;vertical-align:top}th{background:#eee}pre{background:#f6f6f6;border:1px solid #ddd;padding:8px;white-space:pre-wrap}.kv-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px}.kv{border:1px solid #ddd;padding:4px 8px;background:#f6f6f6}.k{font-size:11px;color:#555;text-transform:uppercase}.v{font-weight:600}.small{font-size:12px;color:#555}svg{max-width:100%;height:auto}";

export function defaultModel({ feature, input, result, at }) {
  const name = app.get().profile?.displayName || app.get().user?.name || "";
  return {
    title: `${feature.id}: ${feature.title}`,
    author: name,
    date: localDay(),
    lab: labName(feature.lab),
    featureId: feature.id,
    ranAt: at,
    input,
    result,
    aim: `To use the ${feature.title} feature to ${feature.summary.charAt(0).toLowerCase()}${feature.summary.slice(1)}`.replace(
      /\.*$/,
      ".",
    ),
    method: `I opened ${feature.id} in the MAU Virtual Technology Lab, entered the inputs shown below, and ran it.`,
    observations: "",
    conclusion: "",
  };
}

const textOrNote = (t, note) =>
  t.trim() ? h("p", { style: { whiteSpace: "pre-wrap" } }, t) : h("p", { class: "small" }, note);

export function buildReportNode(m) {
  const inputs = Object.entries(m.input || {});
  return h(
    "article",
    { class: "report" },
    h("h1", null, m.title),
    h("div", { class: "small" }, `${m.author ? `${m.author} · ` : ""}${m.date} · ${m.lab}`),
    h("h2", null, "Aim"),
    textOrNote(m.aim, "Not stated."),
    h("h2", null, "Method"),
    textOrNote(m.method, "Not stated."),
    h("h2", null, "Inputs"),
    inputs.length
      ? h(
          "table",
          null,
          h("thead", null, h("tr", null, h("th", null, "Input"), h("th", null, "Value"))),
          h(
            "tbody",
            null,
            inputs.map(([k, v]) =>
              h(
                "tr",
                null,
                h("td", null, k),
                h("td", null, h("pre", { style: { margin: 0 } }, String(v))),
              ),
            ),
          ),
        )
      : h("p", { class: "small" }, "No inputs."),
    h("h2", null, "Result"),
    renderStatic(m.result),
    h("h2", null, "Observations"),
    textOrNote(m.observations, "None recorded."),
    h("h2", null, "Conclusion"),
    textOrNote(m.conclusion, "None recorded."),
    h(
      "p",
      { class: "small", style: { marginTop: "18px" } },
      `Generated in the MAU Virtual Technology Lab on ${dateTime(new Date().toISOString())}. The result comes from a practice simulation run at ${dateTime(m.ranAt)}.`,
    ),
  );
}

export function toMarkdown(m) {
  const inputs = Object.entries(m.input || {})
    .map(
      ([k, v]) =>
        `- **${k}**: ${String(v).includes("\n") ? `\n\n  \`\`\`\n  ${String(v).replace(/\n/g, "\n  ")}\n  \`\`\`` : `\`${String(v)}\``}`,
    )
    .join("\n");
  return [
    `# ${m.title}`,
    "",
    `${m.author ? `${m.author} · ` : ""}${m.date} · ${m.lab}`,
    "",
    "## Aim",
    "",
    m.aim || "Not stated.",
    "",
    "## Method",
    "",
    m.method || "Not stated.",
    "",
    "## Inputs",
    "",
    inputs || "No inputs.",
    "",
    "## Result",
    "",
    "```json",
    JSON.stringify(m.result, null, 2),
    "```",
    "",
    "## Observations",
    "",
    m.observations || "None recorded.",
    "",
    "## Conclusion",
    "",
    m.conclusion || "None recorded.",
    "",
    `*Generated in the MAU Virtual Technology Lab. Practice simulation run at ${m.ranAt}.*`,
    "",
  ].join("\n");
}

export const toHtml = (m) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${m.title.replace(/[<>&]/g, "")}</title><style>${STYLE}</style></head><body>${buildReportNode(m).outerHTML}</body></html>`;

export function printNode(node) {
  const root = h("div", { class: "print-root" }, node);
  const done = () => {
    document.body.classList.remove("printing");
    root.remove();
    window.removeEventListener("afterprint", done);
  };
  document.body.append(root);
  document.body.classList.add("printing");
  window.addEventListener("afterprint", done);
  window.print();
  setTimeout(() => {
    if (document.body.classList.contains("printing")) done();
  }, 60000);
}

export function openReportBuilder(ctx) {
  const m = defaultModel(ctx);
  const field = (id, label, key, rows) => {
    const el = h(
      "textarea",
      {
        class: "textarea",
        id,
        rows,
        onInput: () => {
          m[key] = el.value;
        },
      },
      m[key],
    );
    return h("div", { class: "field" }, h("label", { class: "label", for: id }, label), el);
  };
  const titleIn = h("input", {
    class: "input",
    id: "rp-title",
    value: m.title,
    onInput: (e) => {
      m.title = e.target.value;
    },
  });
  const authorIn = h("input", {
    class: "input",
    id: "rp-author",
    value: m.author,
    onInput: (e) => {
      m.author = e.target.value;
    },
  });
  const body = h(
    "div",
    null,
    h(
      "div",
      { class: "grid cols-2" },
      h(
        "div",
        { class: "field" },
        h("label", { class: "label", for: "rp-title" }, "Title"),
        titleIn,
      ),
      h(
        "div",
        { class: "field" },
        h("label", { class: "label", for: "rp-author" }, "Name"),
        authorIn,
      ),
    ),
    field("rp-aim", "Aim", "aim", 2),
    field("rp-method", "Method", "method", 3),
    field("rp-obs", "Observations", "observations", 4),
    field("rp-con", "Conclusion", "conclusion", 3),
    h(
      "p",
      { class: "small mut" },
      "The inputs and the result are filled in for you from this run.",
    ),
    h(
      "div",
      { class: "row" },
      h(
        "button",
        {
          class: "btn",
          onClick: () => download(`${m.featureId}-report.md`, toMarkdown(m), "text/markdown"),
        },
        icon("download", { size: 14 }),
        "Markdown",
      ),
      h(
        "button",
        {
          class: "btn",
          onClick: () => download(`${m.featureId}-report.html`, toHtml(m), "text/html"),
        },
        icon("download", { size: 14 }),
        "HTML",
      ),
      h(
        "button",
        {
          class: "btn",
          onClick: async (e) => {
            try {
              const r = await api.run("EVL-004", {
                action: "submit",
                taskId: `${m.featureId}-report`,
                content: toMarkdown(m).slice(0, 190000),
                note: "Lab report",
                maxVersions: 10,
              });
              toastOk(`Saved to portfolio (version ${r.result.version})`);
            } catch (er) {
              toastFail("Not saved", er.message);
            }
          },
        },
        icon("folder", { size: 14 }),
        "Save to portfolio",
      ),
    ),
  );
  openModal({
    title: "Lab report",
    body,
    wide: true,
    actions: [
      { label: "Close" },
      {
        label: "Print or save as PDF",
        primary: true,
        keepOpen: true,
        onClick: () => {
          printNode(buildReportNode(m));
          return false;
        },
      },
    ],
  });
}
