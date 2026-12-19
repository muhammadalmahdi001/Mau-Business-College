// Saved results: full copies of results the learner chose to keep (the run history keeps inputs only).
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { diffObjects, renderObjectDiff } from "../lib/diff.mjs";
import { renderResult } from "../lib/result.mjs";
import { jsonTree } from "../lib/result.mjs";
import { bytes, dateTime, relTime } from "../lib/format.mjs";
import { openModal, confirmDialog, promptDialog } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Saved results";

export async function render(ctx) {
  let { snapshots } = await api.snapshots(ctx.query.feature);
  const picked = new Set();
  const wrap = h("div", { class: "page" });
  const compareBtn = h(
    "button",
    { class: "btn", disabled: true, onClick: () => compare() },
    icon("columns", { size: 14 }),
    "Compare 2",
  );

  const shareLink = (s) => {
    const values = Object.fromEntries(
      Object.entries(s.input).map(([k, v]) => [k, typeof v === "object" ? JSON.stringify(v) : v]),
    );
    return `#/feature/${s.featureId}?i=${btoa(unescape(encodeURIComponent(JSON.stringify(values))))}`;
  };

  async function open(s) {
    try {
      const full = await api.snapshot(s.id);
      openModal({
        title: `${full.featureId} · ${full.title}`,
        wide: true,
        body: h(
          "div",
          { class: "stack" },
          h("div", { class: "small mut" }, `Saved ${dateTime(full.createdAt)}`),
          full.note && h("div", { class: "callout" }, full.note),
          h(
            "div",
            null,
            h("h4", null, "Inputs"),
            h("div", { class: "card card-body" }, jsonTree(full.input, { open: 1 })),
          ),
          h(
            "div",
            null,
            h("h4", null, "Result"),
            renderResult(full.result, { name: `${full.featureId}-saved` }),
          ),
        ),
        actions: [
          { label: "Close" },
          {
            label: "Rerun with these inputs",
            primary: true,
            onClick: () => {
              window.location.hash = shareLink(full);
            },
          },
        ],
      });
    } catch (e) {
      toastFail("Cannot open it", e.message);
    }
  }

  async function compare() {
    const [a, b] = snapshots
      .filter((s) => picked.has(s.id))
      .sort((x, y) => x.createdAt.localeCompare(y.createdAt));
    try {
      const [fa, fb] = await Promise.all([api.snapshot(a.id), api.snapshot(b.id)]);
      openModal({
        title: "Compare saved results",
        wide: true,
        body: h(
          "div",
          { class: "stack" },
          fa.featureId !== fb.featureId &&
            h(
              "div",
              { class: "callout warn" },
              "These are different features, so most fields will differ.",
            ),
          h("h3", null, "Inputs"),
          renderObjectDiff(diffObjects(fa.input, fb.input), {
            labelA: `${fa.featureId} · ${relTime(fa.createdAt)}`,
            labelB: `${fb.featureId} · ${relTime(fb.createdAt)}`,
          }),
          h("h3", null, "Results"),
          renderObjectDiff(diffObjects(fa.result, fb.result), {
            labelA: "Earlier",
            labelB: "Later",
          }),
        ),
        actions: [{ label: "Close", primary: true }],
      });
    } catch (e) {
      toastFail("Could not compare", e.message);
    }
  }

  function card(s) {
    const pick = h("input", {
      type: "checkbox",
      "aria-label": `Select “${s.title}” for comparison`,
      checked: picked.has(s.id),
      onChange: (e) => {
        if (e.target.checked) {
          if (picked.size >= 2) {
            e.target.checked = false;
            return;
          }
          picked.add(s.id);
        } else picked.delete(s.id);
        compareBtn.disabled = picked.size !== 2;
      },
    });
    return h(
      "div",
      { class: "card note-card" },
      h(
        "div",
        { class: "row between" },
        h("div", { class: "row-nowrap" }, pick, h("h3", { class: "truncate" }, s.title)),
        h("a", { class: "badge brand", href: `#/feature/${s.featureId}` }, s.featureId),
      ),
      s.note
        ? h("div", { class: "small mut-2" }, s.note)
        : h("div", { class: "small mut" }, "No note"),
      h("div", { class: "small mut" }, `${relTime(s.createdAt)} · ${bytes(s.bytes)}`),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn sm primary", onClick: () => open(s) }, "Open"),
        h(
          "button",
          {
            class: "btn sm",
            onClick: async () => {
              const n = await promptDialog({
                title: "Edit note",
                label: "Note",
                value: s.note,
                multiline: true,
                validate: () => null,
              });
              if (n === null) return;
              try {
                await api.updateSnapshot(s.id, { note: n });
                s.note = n;
                draw();
              } catch (e) {
                toastFail("Not saved", e.message);
              }
            },
          },
          icon("edit", { size: 13 }),
          "Note",
        ),
        h(
          "button",
          {
            class: "btn sm ghost",
            onClick: async () => {
              if (
                await confirmDialog({
                  title: "Delete saved result?",
                  message: "This cannot be undone.",
                  confirmLabel: "Delete",
                  danger: true,
                })
              ) {
                try {
                  await api.deleteSnapshot(s.id);
                  snapshots = snapshots.filter((x) => x.id !== s.id);
                  picked.delete(s.id);
                  draw();
                  toastOk("Deleted");
                } catch (e) {
                  toastFail("Could not delete", e.message);
                }
              }
            },
          },
          icon("trash", { size: 13 }),
          "Delete",
        ),
      ),
    );
  }

  function draw() {
    compareBtn.disabled = picked.size !== 2;
    wrap.replaceChildren(
      pageHead({
        title: "Saved results",
        sub: `Results you chose to keep (up to 40). Save one from the workbench after a run.${ctx.query.feature ? ` Showing ${ctx.query.feature}.` : ""}`,
        actions: [
          compareBtn,
          ctx.query.feature && h("a", { class: "btn ghost", href: "#/snapshots" }, "Show all"),
        ],
      }),
      snapshots.length
        ? h("div", { class: "grid cols-2" }, snapshots.map(card))
        : emptyState({
            iconName: "bookmark",
            title: "Nothing saved yet",
            body: "After a run, press “Save result” to keep the full output for later or to compare with another run.",
            action: h("a", { class: "btn primary", href: "#/labs" }, "Browse labs"),
          }),
    );
  }
  draw();
  return wrap;
}
