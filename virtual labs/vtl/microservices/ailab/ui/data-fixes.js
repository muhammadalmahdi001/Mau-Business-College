// Data fixes: turn the profile's warnings and missing-value counts into concrete preparation steps,
// let the learner tick the ones they agree with, and create the cleaned dataset in one go.
import {
  h,
  get,
  post,
  mount,
  field,
  badge,
  callout,
  card,
  table,
  fmt,
  empty,
  describeError,
  toast,
  navigate,
} from "./kit.js";
import { invalidateCatalogues } from "./forms.js";

const LEVEL_KIND = { high: "down", medium: "warn", low: "info" };

/** Build the list of suggestions. Each has an id, the derive op it would run, why, and whether it is ticked by default. */
export function suggestFixes(profile, meta) {
  const fixes = [];
  const seen = new Set();
  const add = (fix) => {
    if (!seen.has(fix.key)) {
      seen.add(fix.key);
      fixes.push(fix);
    }
  };
  const columnInfo = (name) => profile.columns.find((c) => c.name === name);

  for (const w of profile.warnings) {
    if (w.code === "duplicate_rows") {
      add({
        key: "dedupe",
        title: "Remove duplicate rows",
        why: w.message,
        level: w.level,
        op: { op: "dedupe" },
        checked: true,
      });
    } else if (
      w.code === "constant_column" ||
      w.code === "id_like" ||
      w.code === "mostly_missing"
    ) {
      if (w.column === meta.target) continue;
      const reasons = {
        constant_column: "Every row has the same value, so it cannot help a model.",
        id_like: "Almost every value is unique: an identifier, not a feature.",
        mostly_missing: "Most of this column is empty.",
      };
      add({
        key: `drop:${w.column}`,
        title: `Drop "${w.column}"`,
        why: `${w.message} ${reasons[w.code]}`,
        level: w.level,
        op: { op: "drop", columns: [w.column] },
        checked: true,
      });
    } else if (w.code === "possible_leakage") {
      if (w.column === meta.target) continue;
      add({
        key: `drop:${w.column}`,
        title: `Drop "${w.column}" (possible leakage)`,
        why: `${w.message} Only tick this if the column would not be known when you make a real prediction.`,
        level: w.level,
        op: { op: "drop", columns: [w.column] },
        checked: false,
      });
    } else if (w.code === "collinear") {
      const [a, b] = String(w.column).split(",");
      if (b && b !== meta.target)
        add({
          key: `drop:${b}`,
          title: `Drop "${b}" (nearly duplicates "${a}")`,
          why: w.message,
          level: w.level,
          op: { op: "drop", columns: [b] },
          checked: false,
        });
    } else if (w.code === "skewed") {
      const info = columnInfo(w.column);
      if (info?.type === "numeric" && info.stats.min >= 0 && w.column !== meta.target) {
        add({
          key: `log:${w.column}`,
          title: `Add a log-transformed copy of "${w.column}"`,
          why: `${w.message} The original stays; the copy is named ${w.column}_log1p.`,
          level: w.level,
          op: { op: "transform", column: w.column, fn: "log1p", into: `${w.column}_log1p` },
          checked: false,
        });
      }
    }
  }

  // Missing values that are common enough to matter but not so common the column should be dropped.
  for (const c of profile.columns) {
    if (!c.missing || c.missingPct >= 50 || c.name === meta.target) continue;
    add({
      key: `impute:${c.name}`,
      title: `Fill the ${c.missing} missing value${c.missing === 1 ? "" : "s"} in "${c.name}"`,
      why:
        c.type === "numeric"
          ? "Replaced with the median, which outliers do not distort."
          : "Replaced with the most common value.",
      level: c.missingPct > 20 ? "medium" : "low",
      op: { op: "impute", column: c.name, strategy: "median" },
      checked: true,
    });
  }
  return fixes;
}

export async function dataFixesTab(meta, body) {
  mount(body, h("p", { class: "muted" }, "Reading the profile…"));
  let profile;
  try {
    profile = await get(
      `/datasets/${meta.id}/profile${meta.target ? `?target=${encodeURIComponent(meta.target)}` : ""}`,
    );
  } catch (e) {
    mount(body, callout("bad", describeError(e)));
    return;
  }
  const fixes = suggestFixes(profile, meta);
  if (!fixes.length) {
    mount(
      body,
      h(
        "div",
        { class: "stack" },
        callout(
          "good",
          h("b", null, "Nothing obvious to fix. "),
          "The profile found no duplicate rows, empty or constant columns, identifiers, or missing values worth filling.",
        ),
        h("p", { class: "muted" }, "You can still make your own changes in the Prepare tab."),
      ),
    );
    return;
  }

  const chosen = new Set(fixes.filter((f) => f.checked).map((f) => f.key));
  const name = field("Name for the cleaned dataset", { value: `${meta.name}-clean` });
  const preview = h("div");
  const tableBox = h("div");

  const drawPreview = () => {
    const ops = fixes.filter((f) => chosen.has(f.key)).map((f) => f.op);
    // Merge several column drops into one step, so the derived dataset records a short, readable recipe.
    const drops = ops.filter((o) => o.op === "drop").flatMap((o) => o.columns);
    const merged = [
      ...ops.filter((o) => o.op !== "drop"),
      ...(drops.length ? [{ op: "drop", columns: drops }] : []),
    ];
    mount(
      preview,
      merged.length
        ? h(
            "div",
            { class: "stack" },
            h("h4", null, "Steps that will run, in order"),
            h("pre", { class: "code" }, JSON.stringify(merged, null, 2)),
          )
        : h("p", { class: "muted" }, "Tick at least one fix."),
    );
    return merged;
  };

  const drawTable = () =>
    mount(
      tableBox,
      table(
        [
          {
            label: "",
            sortable: false,
            render: (f) =>
              h("input", {
                type: "checkbox",
                checked: chosen.has(f.key),
                onchange: (e) => {
                  if (e.target.checked) chosen.add(f.key);
                  else chosen.delete(f.key);
                  drawPreview();
                },
              }),
          },
          { label: "Fix", render: (f) => h("b", null, f.title), sortable: false },
          { label: "Why", render: (f) => h("span", { class: "small" }, f.why), sortable: false },
          {
            label: "Level",
            render: (f) => badge(f.level, LEVEL_KIND[f.level]),
            sort: (f) => ({ high: 0, medium: 1, low: 2 })[f.level],
          },
        ],
        fixes,
        { dense: true },
      ),
    );

  drawTable();
  const merged = drawPreview();
  void merged;
  mount(
    body,
    h(
      "div",
      { class: "stack" },
      callout(
        "",
        `${fixes.length} suggestion${fixes.length === 1 ? "" : "s"} from the profile. Ticked ones are low-risk; unticked ones need your judgement. The original dataset is never changed.`,
      ),
      card(null, tableBox, { flat: true }),
      card(
        "What will run",
        h(
          "div",
          { class: "stack" },
          preview,
          h(
            "div",
            { class: "form-grid two", style: { alignItems: "end" } },
            name.node,
            h(
              "div",
              { class: "btn-row" },
              h(
                "button",
                {
                  class: "btn primary",
                  type: "button",
                  onclick: async () => {
                    const ops = drawPreview();
                    if (!ops.length) {
                      toast("Tick at least one fix.", "err");
                      return;
                    }
                    try {
                      const created = await post(`/datasets/${meta.id}/derive`, {
                        name: name.get().trim(),
                        ops,
                      });
                      invalidateCatalogues();
                      toast("Cleaned dataset created", "good");
                      navigate(`/datasets/${created.id}`);
                    } catch (e) {
                      toast(describeError(e), "err");
                    }
                  },
                },
                "Create the cleaned dataset",
              ),
            ),
          ),
        ),
      ),
    ),
  );
  void fmt;
  void empty;
}
