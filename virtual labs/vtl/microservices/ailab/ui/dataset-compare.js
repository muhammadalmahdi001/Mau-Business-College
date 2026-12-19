// Compare two datasets by structure: which columns were added, removed or changed type, and how the size differs.
import { h, mount, field, badge, callout, card, table, fmt, kv, empty, stat } from "./kit.js";
import { datasetList } from "./forms.js";

export async function datasetCompareTab(meta, body) {
  const all = (await datasetList()).filter((d) => d.id !== meta.id);
  if (!all.length) {
    mount(body, empty("Nothing to compare with", "Create or upload another dataset first."));
    return;
  }
  // Prefer the dataset that shares the most columns: usually an earlier version of the same data.
  const mine = new Set(meta.schema.map((c) => c.name));
  const ranked = [...all].sort(
    (a, b) =>
      b.schema.filter((c) => mine.has(c.name)).length -
      a.schema.filter((c) => mine.has(c.name)).length,
  );
  const pick = field("Compare with", {
    type: "select",
    value: ranked[0].id,
    options: ranked.map((d) => [d.id, `${d.name} (${fmt.num(d.rows)} rows, ${d.cols} columns)`]),
  });
  const out = h("div");

  const draw = () => {
    const other = all.find((d) => d.id === pick.get());
    const a = new Map(meta.schema.map((c) => [c.name, c]));
    const b = new Map(other.schema.map((c) => [c.name, c]));
    const rows = [];
    for (const [name, col] of a) {
      if (!b.has(name)) rows.push({ name, status: "only here", here: col.type, there: "" });
      else if (b.get(name).type !== col.type)
        rows.push({ name, status: "type differs", here: col.type, there: b.get(name).type });
      else rows.push({ name, status: "same", here: col.type, there: col.type });
    }
    for (const [name, col] of b)
      if (!a.has(name)) rows.push({ name, status: "only there", here: "", there: col.type });
    const order = { "type differs": 0, "only here": 1, "only there": 2, same: 3 };
    rows.sort((x, y) => order[x.status] - order[y.status] || x.name.localeCompare(y.name));

    const same = rows.filter((r) => r.status === "same").length;
    const kind = { same: "up", "type differs": "down", "only here": "warn", "only there": "warn" };
    mount(
      out,
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "cols c3" },
          stat(`${fmt.num(meta.rows)} vs ${fmt.num(other.rows)}`, "rows here and there"),
          stat(`${same} of ${Math.max(a.size, b.size)}`, "columns identical in name and type"),
          stat(
            meta.fingerprint === other.fingerprint ? "identical" : "different",
            "content fingerprint",
            meta.fingerprint === other.fingerprint ? "ok" : "",
          ),
        ),
        rows.every((r) => r.status === "same") && a.size === b.size
          ? callout(
              "good",
              "The two datasets have exactly the same columns and types. A model trained on one can score the other.",
            )
          : callout(
              "warn",
              h("b", null, "The structure differs. "),
              "A model trained on one dataset needs every input column present, with the same type, in the other.",
            ),
        meta.target !== other.target
          ? callout(
              "",
              `Targets differ: "${meta.target || "none"}" here, "${other.target || "none"}" there.`,
            )
          : null,
        card(
          null,
          table(
            [
              { label: "Column", render: (r) => h("b", null, r.name), key: "name" },
              {
                label: "Here",
                render: (r) => r.here || h("span", { class: "muted" }, "absent"),
                sortable: false,
              },
              {
                label: other.name,
                render: (r) => r.there || h("span", { class: "muted" }, "absent"),
                sortable: false,
              },
              {
                label: "Result",
                render: (r) => badge(r.status, kind[r.status]),
                sort: (r) => order[r.status],
              },
            ],
            rows,
            { dense: true },
          ),
          { flat: true },
        ),
        kv([
          ["Created here", fmt.time(meta.createdAt)],
          ["Created there", fmt.time(other.createdAt)],
          ["Size here", fmt.bytes(meta.bytes)],
          ["Size there", fmt.bytes(other.bytes)],
        ]),
      ),
    );
  };
  pick.input.addEventListener("change", draw);
  mount(
    body,
    h("div", { class: "stack" }, h("div", { style: { maxWidth: "420px" } }, pick.node), out),
  );
  draw();
}
