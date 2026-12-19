import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { diffObjects, renderObjectDiff } from "../lib/diff.mjs";
import { openModal, confirmDialog } from "../lib/modal.mjs";
import { dateTime, duration, relTime, plural } from "../lib/format.mjs";
import { jsonTree } from "../lib/result.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { download, toCsv } from "../lib/util.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Run history";

export async function render(ctx) {
  const state = {
    items: [],
    total: 0,
    next: null,
    ok: ctx.query.ok || "",
    feature: ctx.query.feature || "",
    picked: new Set(),
  };
  const list = h("div", { class: "card" });
  const more = h("div", { class: "pager" });
  const compareBtn = h(
    "button",
    { class: "btn", disabled: true, onClick: () => compare() },
    icon("columns", { size: 14 }),
    "Compare 2",
  );
  const featIn = h("input", {
    class: "input",
    placeholder: "Feature code, e.g. IPL-003",
    value: state.feature,
    "aria-label": "Filter by feature",
    pattern: "[A-Za-z]+-\\d+",
    style: { maxWidth: "220px" },
  });
  const okSel = h(
    "select",
    { class: "select", "aria-label": "Outcome" },
    [
      ["", "All outcomes"],
      ["1", "Succeeded only"],
    ].map(([v, l]) => h("option", { value: v, selected: v === state.ok }, l)),
  );

  async function load(reset) {
    if (reset) {
      state.items = [];
      state.next = null;
    }
    const r = await api.history({
      limit: 40,
      before: state.next,
      feature: state.feature.toUpperCase() || undefined,
      ok: state.ok || undefined,
    });
    state.items.push(...r.items);
    state.total = r.total;
    state.next = r.nextBefore;
    draw();
  }

  function row(r) {
    const pick = h("input", {
      type: "checkbox",
      "aria-label": `Select run of ${r.featureId} for comparison`,
      checked: state.picked.has(r.id),
      onClick: (e) => e.stopPropagation(),
      onChange: (e) => {
        if (e.target.checked) {
          if (state.picked.size >= 2) {
            e.target.checked = false;
            return;
          }
          state.picked.add(r.id);
        } else state.picked.delete(r.id);
        compareBtn.disabled = state.picked.size !== 2;
      },
    });
    return h(
      "div",
      {
        class: ["run-row", !r.ok && "fail"],
        role: "button",
        tabindex: 0,
        onClick: () => detail(r),
        onKeydown: (e) => {
          if (e.key === "Enter") detail(r);
        },
      },
      pick,
      h(
        "div",
        { style: { minWidth: 0 } },
        h(
          "div",
          { class: "truncate" },
          h("span", { class: "mono", style: { fontWeight: 650 } }, r.featureId),
          ` ${r.title}`,
        ),
        h(
          "div",
          { class: "small mut truncate" },
          r.ok ? r.summary?.preview || r.summary?.kind || "Completed" : `Error: ${r.error}`,
        ),
      ),
      h("div", { class: "when" }, relTime(r.at), h("div", null, duration(r.ms))),
    );
  }
  function draw() {
    list.replaceChildren(
      ...(state.items.length
        ? state.items.map(row)
        : [
            emptyState({
              iconName: "history",
              title: "No runs yet",
              body: "Every feature run is recorded here, including the ones that fail.",
              action: h("a", { class: "btn primary", href: "#/labs" }, "Browse labs"),
            }),
          ]),
    );
    more.replaceChildren(
      ...(state.next
        ? [h("button", { class: "btn", onClick: () => load(false) }, "Load older runs")]
        : []),
    );
    total.textContent = `${state.total} run${state.total === 1 ? "" : "s"} kept (latest 600)`;
  }
  const total = h("span", { class: "small mut" });

  function detail(r) {
    const body = h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "row" },
        h("span", { class: ["badge", r.ok ? "ok" : "bad", "dot"] }, r.ok ? "Succeeded" : "Failed"),
        h("span", { class: "small mut" }, `${dateTime(r.at)} · ${duration(r.ms)}`),
      ),
      !r.ok && h("div", { class: "callout bad" }, r.error),
      r.ok &&
        r.summary &&
        h(
          "div",
          { class: "callout" },
          h("strong", null, "What it produced"),
          r.summary.preview || r.summary.kind,
          r.summary.flags?.length ? ` · ${r.summary.flags.join(", ")}` : "",
        ),
      h("h4", null, "Inputs"),
      h("div", { class: "card card-body" }, jsonTree(r.input, { open: 1 })),
      r.truncated &&
        h(
          "div",
          { class: "callout warn" },
          "Some long inputs were shortened when this run was logged.",
        ),
    );
    openModal({
      title: `${r.featureId} · ${r.title}`,
      body,
      wide: true,
      actions: [
        { label: "Close" },
        {
          label: "Open in workbench",
          primary: true,
          onClick: () => {
            try {
              window.sessionStorage.setItem(
                "vtl.pending-input",
                JSON.stringify({ id: r.featureId, input: r.input }),
              );
            } catch {
              /* optional */
            }
            window.location.hash = `#/feature/${r.featureId}?i=${encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(Object.fromEntries(Object.entries(r.input).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : v]))))))).replace(/%3D/g, "=")}`;
          },
        },
      ],
    });
  }

  function compare() {
    const [a, b] = state.items
      .filter((x) => state.picked.has(x.id))
      .sort((x, y) => x.at.localeCompare(y.at));
    openModal({
      title: "Compare two runs",
      wide: true,
      body: h(
        "div",
        { class: "stack" },
        a.featureId !== b.featureId &&
          h(
            "div",
            { class: "callout warn" },
            "These runs are of different features, so most fields will differ.",
          ),
        h("h3", null, "Inputs"),
        renderObjectDiff(diffObjects(a.input, b.input), {
          labelA: `${a.featureId} · ${relTime(a.at)}`,
          labelB: `${b.featureId} · ${relTime(b.at)}`,
        }),
        h("h3", null, "Outcome"),
        renderObjectDiff(
          diffObjects(
            { ok: a.ok, ms: a.ms, summary: a.summary?.preview ?? a.error },
            { ok: b.ok, ms: b.ms, summary: b.summary?.preview ?? b.error },
          ),
        ),
      ),
      actions: [{ label: "Close", primary: true }],
    });
  }

  const exportCsv = () =>
    download(
      "vtl-run-history.csv",
      toCsv([
        ["when", "feature", "title", "ok", "ms", "summary_or_error"],
        ...state.items.map((r) => [
          r.at,
          r.featureId,
          r.title,
          r.ok,
          r.ms,
          r.ok ? r.summary?.preview : r.error,
        ]),
      ]),
      "text/csv",
    );
  const clearAll = async () => {
    if (
      !(await confirmDialog({
        title: "Clear run history?",
        message:
          "This removes the saved inputs of past runs. Your progress, notes and portfolio are not affected.",
        confirmLabel: "Clear history",
        danger: true,
      }))
    )
      return;
    try {
      await api.clearHistory();
      toastOk("History cleared");
      await load(true);
    } catch (e) {
      toastFail("Could not clear", e.message);
    }
  };
  featIn.addEventListener("change", () => {
    state.feature = featIn.value.trim();
    load(true);
  });
  okSel.addEventListener("change", () => {
    state.ok = okSel.value;
    load(true);
  });
  await load(true);
  if (ctx.query.run) {
    try {
      const r = await api.run_(ctx.query.run);
      detail(r);
    } catch {
      /* run may have rolled off the log */
    }
  }
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Run history",
      sub: "Every run you make, newest first. Open one to see what you entered.",
      actions: [
        compareBtn,
        h(
          "button",
          { class: "btn", onClick: exportCsv, disabled: !state.items.length },
          icon("download", { size: 14 }),
          "CSV",
        ),
        h(
          "button",
          { class: "btn ghost", onClick: clearAll },
          icon("trash", { size: 14 }),
          "Clear",
        ),
      ],
    }),
    h("div", { class: "filters" }, featIn, okSel, h("span", { class: "spacer" }), total),
    list,
    more,
  );
}
