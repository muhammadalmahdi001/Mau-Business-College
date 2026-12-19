// The workbench: run one feature, keep presets and drafts, read the result, compare runs,
// rate how well you know it (spaced review), take notes and save results as portfolio evidence.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { buildForm, defaultsOf } from "../lib/form.mjs";
import { renderResult } from "../lib/result.mjs";
import { renderMarkdown, plainPreview } from "../lib/markdown.mjs";
import { diffObjects, renderObjectDiff } from "../lib/diff.mjs";
import { drafts } from "../lib/storage.mjs";
import { bind } from "../lib/shortcuts.mjs";
import { openModal, promptDialog, confirmDialog } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail, toast, warn as toastWarn } from "../lib/toast.mjs";
import { copyText, deepEqual, debounce } from "../lib/util.mjs";
import { dateTime, duration, labName, relTime, plural } from "../lib/format.mjs";
import { timer, start as startTimer, attachTo } from "../lib/timer.mjs";
import { setBusy } from "../lib/dom.mjs";
import { queueable } from "../lib/offline.mjs";
import { setQuery } from "../lib/router.mjs";
import { pageHead, tabs, emptyState, statusBadge } from "../components/ui.mjs";
import { openReportBuilder } from "../components/report.mjs";
import { askHelpDialog } from "./help-requests.mjs";
import { collectionPicker } from "./collections.mjs";
import { navigate } from "../lib/router.mjs";

export const title = (ctx) => ctx.params.id;

// Cleanup callbacks registered by the page currently on screen; the router calls dispose() on leave.
let cleanups = [];

const INTERACTIVE = {
  "IPL-109": ["../topology.html", "Open the drag-and-drop topology canvas"],
  "AUT-201": ["../timetable.html", "Open the timetable grid"],
  "AUT-202": ["../seating.html", "Open the exam hall seating map"],
};
const QUALITY = [
  [0, "Blank"],
  [1, "Lost"],
  [2, "Shaky"],
  [3, "Got it"],
  [4, "Good"],
  [5, "Easy"],
];

const encodeShare = (values) => {
  try {
    return btoa(unescape(encodeURIComponent(JSON.stringify(values))));
  } catch {
    return null;
  }
};
const decodeShare = (s) => {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(s))));
  } catch {
    return null;
  }
};

export async function render(ctx) {
  const id = ctx.params.id;
  let f;
  try {
    f = await api.feature(id);
  } catch (e) {
    return h(
      "div",
      { class: "page narrow" },
      emptyState({
        iconName: "lock",
        title: e.status === 404 ? "No such feature" : "Not available",
        body: e.message,
        action: h("a", { class: "btn", href: "#/labs" }, "Back to labs"),
      }),
    );
  }
  attachTo(id);

  // ---- state ----
  const shared = ctx.query.i ? decodeShare(ctx.query.i) : null;
  const draft = drafts.get(id);
  const defaults = defaultsOf(f.fields);
  const initial = { ...defaults, ...(draft?.values || {}), ...(shared || {}) };
  const st = {
    last: null,
    prev: null,
    running: false,
    tab: ctx.query.tab || "run",
    presets: f.presets,
    runs: f.runs,
    notes: f.notes,
    review: f.review,
    favourite: f.favourite,
  };

  // ---- form ----
  const saveDraft = debounce((v) => {
    deepEqual(v, defaults) ? drafts.clear(id) : drafts.set(id, v);
    updateDirty();
  }, 400);
  const form = buildForm(f.fields, { values: initial, onChange: (v) => saveDraft(v) });
  const dirty = h("span", { class: "badge warn", hidden: true }, "edited");
  const updateDirty = () => {
    dirty.hidden = deepEqual(form.getValues(), defaults);
  };
  updateDirty();

  const status = h("span", { class: "wb-status mut-2", role: "status", "aria-live": "polite" });
  const runBtn = h(
    "button",
    { class: "btn primary", type: "button", onClick: () => run() },
    icon("play", { size: 14 }),
    "Run ",
    h("kbd", { style: { marginLeft: "4px" } }, "Ctrl↵"),
  );
  const resetBtn = h(
    "button",
    {
      class: "btn",
      type: "button",
      title: "Restore the default inputs",
      onClick: () => {
        form.setValues(defaults);
        drafts.clear(id);
        updateDirty();
        status.textContent = "Inputs reset.";
      },
    },
    icon("refresh", { size: 14 }),
    "Reset",
  );
  const lastBtn = h(
    "button",
    {
      class: "btn ghost",
      type: "button",
      disabled: !f.attempts?.lastInput,
      title: "Load the inputs from your last run",
      onClick: () => {
        form.setValues(f.attempts.lastInput);
        updateDirty();
        status.textContent = "Loaded inputs from your last run.";
      },
    },
    icon("history", { size: 14 }),
    "Last inputs",
  );

  // presets
  const presetSel = h("select", {
    class: "select",
    "aria-label": "Saved presets",
    onChange: () => {
      const p = st.presets.find((x) => x.id === presetSel.value);
      if (p) {
        form.setValues(p.input);
        updateDirty();
        status.textContent = `Loaded preset “${p.name}”.`;
      }
      delBtn.hidden = !p;
    },
  });
  const delBtn = h(
    "button",
    {
      class: "btn sm icon ghost",
      "aria-label": "Delete selected preset",
      hidden: true,
      onClick: async () => {
        const p = st.presets.find((x) => x.id === presetSel.value);
        if (
          !p ||
          !(await confirmDialog({
            title: "Delete preset?",
            message: `Delete “${p.name}”?`,
            confirmLabel: "Delete",
            danger: true,
          }))
        )
          return;
        try {
          await api.deletePreset(id, p.id);
          st.presets = st.presets.filter((x) => x.id !== p.id);
          drawPresets();
          toastOk("Preset deleted");
        } catch (e) {
          toastFail("Could not delete", e.message);
        }
      },
    },
    icon("trash", { size: 14 }),
  );
  function drawPresets() {
    presetSel.replaceChildren(
      h("option", { value: "" }, st.presets.length ? "Presets…" : "No presets yet"),
      ...st.presets.map((p) => h("option", { value: p.id }, p.name)),
    );
    delBtn.hidden = true;
  }
  drawPresets();
  const savePresetBtn = h(
    "button",
    {
      class: "btn sm",
      type: "button",
      onClick: async () => {
        if (!form.validate()) return;
        const name = await promptDialog({
          title: "Save inputs as a preset",
          label: "Preset name",
          placeholder: "e.g. Head office /26",
          validate: (v) => (v ? null : "Give it a name"),
        });
        if (!name) return;
        try {
          const p = await api.savePreset(id, name, form.getValues());
          st.presets = [
            p,
            ...st.presets.filter((x) => x.name.toLowerCase() !== name.toLowerCase()),
          ];
          drawPresets();
          presetSel.value = p.id;
          delBtn.hidden = false;
          toastOk("Preset saved", name);
        } catch (e) {
          toastFail("Could not save preset", e.message);
        }
      },
    },
    icon("save", { size: 14 }),
    "Save",
  );

  // ---- result pane ----
  const resultHost = h("div");
  const metaHost = h("div", { class: "run-meta mb-3" });
  const actionsHost = h("div");
  const resultCard = h(
    "div",
    { class: "card", hidden: true },
    h("div", { class: "card-head" }, h("h2", null, "Result"), metaHost),
    h("div", { class: "card-body" }, actionsHost, resultHost),
  );
  const placeholder = h(
    "div",
    { class: "card" },
    emptyState({
      iconName: "terminal",
      title: "Ready when you are",
      body: "Set the inputs on the left and press Run. Your result appears here.",
    }),
  );

  async function run() {
    if (st.running) return;
    if (!form.validate()) {
      status.textContent = "Fix the highlighted fields first.";
      return;
    }
    st.running = true;
    setBusy(runBtn, true, "Running…");
    status.textContent = "";
    const input = form.getValues();
    try {
      const r = await api.run(id, input, { signal: ctx.signal });
      st.prev = st.last;
      st.last = {
        input,
        result: r.result,
        ms: r.ms,
        attempt: r.attempt,
        at: new Date().toISOString(),
      };
      showResult();
      status.replaceChildren(
        h("span", { style: { color: "var(--ok)" } }, `Done in ${duration(r.ms)}`),
      );
      afterRun();
    } catch (e) {
      if (ctx.signal.aborted) return;
      status.replaceChildren(h("span", { style: { color: "var(--bad)" } }, e.message));
      resultCard.hidden = false;
      placeholder.hidden = true;
      metaHost.replaceChildren();
      actionsHost.replaceChildren();
      resultHost.replaceChildren(
        h(
          "div",
          { class: "callout bad", role: "alert" },
          h("strong", null, "The feature rejected those inputs"),
          h("p", null, e.message),
          e.details ? h("pre", null, JSON.stringify(e.details, null, 2)) : null,
          h(
            "p",
            { class: "small mut" },
            "Failed runs are kept in your history so you can see what you tried.",
          ),
        ),
      );
      refreshRuns();
    } finally {
      st.running = false;
      setBusy(runBtn, false);
    }
  }

  function showResult() {
    const r = st.last;
    placeholder.hidden = true;
    resultCard.hidden = false;
    metaHost.replaceChildren(
      h("span", null, icon("clock", { size: 13 }), ` ${duration(r.ms)}`),
      h("span", null, `Run #${r.attempt || "–"}`),
      h("span", null, dateTime(r.at)),
    );
    const ratingRow = h(
      "div",
      { class: "confidence" },
      h("span", { class: "small mut-2" }, "How well do you know this now?"),
      QUALITY.map(([q, label]) =>
        h(
          "button",
          {
            class: "btn sm",
            "aria-pressed": "false",
            title: `${q} – ${label}`,
            onClick: async (e) => {
              try {
                const c = await api.rate(id, q);
                st.review = c;
                for (const b of ratingRow.querySelectorAll("button"))
                  b.setAttribute("aria-pressed", String(b === e.currentTarget));
                toastOk(
                  "Review scheduled",
                  c.interval === 1
                    ? "You will see this again tomorrow."
                    : `You will see this again in ${c.interval} days.`,
                );
                app.set({});
              } catch (er) {
                toastFail("Could not save rating", er.message);
              }
            },
          },
          `${q} ${label}`,
        ),
      ),
    );
    const noteBtn = h(
      "button",
      { class: "btn sm", onClick: () => quickNote() },
      icon("book", { size: 14 }),
      "Note this run",
    );
    const cmpBtn = h(
      "button",
      {
        class: "btn sm",
        disabled: !st.prev,
        title: st.prev ? "Compare with the run before this one" : "Run it twice to compare",
        onClick: () => compare(),
      },
      icon("columns", { size: 14 }),
      "Compare",
    );
    const evBtn = f.stateful
      ? null
      : h(
          "button",
          { class: "btn sm", onClick: () => saveEvidence() },
          icon("folder", { size: 14 }),
          "Save as evidence",
        );
    const snapBtn = h(
      "button",
      {
        class: "btn sm",
        onClick: async () => {
          const note = await promptDialog({
            title: "Save this result",
            label: "Note (optional)",
            placeholder: "What is worth remembering about it?",
            multiline: true,
            confirmLabel: "Save result",
            validate: () => null,
          });
          if (note === null) return;
          try {
            await api.saveSnapshot({ featureId: id, input: r.input, result: r.result, note });
            toastOk("Result saved", "Find it under Saved results.");
          } catch (e) {
            toastFail("Not saved", e.message);
          }
        },
      },
      icon("bookmark", { size: 14 }),
      "Save result",
    );
    const reportBtn = h(
      "button",
      {
        class: "btn sm",
        onClick: () =>
          openReportBuilder({ feature: f, input: r.input, result: r.result, at: r.at }),
      },
      icon("file", { size: 14 }),
      "Lab report",
    );
    const shareBtn = h(
      "button",
      {
        class: "btn sm",
        onClick: async () => {
          const enc = encodeShare(r.input);
          if (!enc || enc.length > 1800) {
            toastWarn("Inputs are too large to put in a link", "Save them as a preset instead.");
            return;
          }
          const url = `${location.origin}${location.pathname}#/feature/${id}?i=${enc}`;
          toastOk(
            (await copyText(url)) ? "Link copied" : "Copy failed",
            "Anyone with an account can open it with these inputs filled in.",
          );
        },
      },
      icon("link", { size: 14 }),
      "Copy link",
    );
    actionsHost.replaceChildren(
      h("div", { class: "row mb-3" }, noteBtn, cmpBtn, snapBtn, evBtn, reportBtn, shareBtn),
      ratingRow,
      h("div", { class: "divider" }),
    );
    resultHost.replaceChildren(renderResult(r.result, { name: id }));
  }

  async function afterRun() {
    refreshRuns();
    try {
      const o = await api.overview();
      app.set({ unread: o.unread, dueReviews: o.reviews.due });
      for (const a of o.newAchievements)
        toast({
          title: `Achievement unlocked: ${a.title}`,
          body: a.description,
          kind: "ok",
          timeout: 7000,
        });
    } catch {
      /* achievements will show next time */
    }
  }

  function compare() {
    const a = st.prev;
    const b = st.last;
    const body = h(
      "div",
      { class: "stack" },
      h("h3", null, "Inputs"),
      renderObjectDiff(diffObjects(a.input, b.input), {
        labelA: "Previous run",
        labelB: "This run",
      }),
      h("h3", null, "Result"),
      renderObjectDiff(diffObjects(a.result, b.result), {
        labelA: "Previous run",
        labelB: "This run",
      }),
    );
    openModal({
      title: "Compare with previous run",
      body,
      wide: true,
      actions: [{ label: "Close", primary: true }],
    });
  }

  async function quickNote() {
    const text = await promptDialog({
      title: `Note on ${id}`,
      label: "What did you notice? (Markdown supported)",
      multiline: true,
      confirmLabel: "Save note",
      validate: (v) => (v.length < 3 ? "Write a few words" : null),
    });
    if (!text) return;
    try {
      const n = await api.createNote({
        featureId: id,
        title: `${id}: ${text.split("\n")[0].slice(0, 60)}`,
        body: text,
        tags: ["run-note"],
      });
      st.notes = [n, ...st.notes];
      drawNotes();
      toastOk("Note saved");
    } catch (e) {
      toastFail("Could not save note", e.message);
    }
  }

  async function saveEvidence() {
    const content =
      `Feature: ${id} — ${f.title}\nRun at: ${st.last.at}\n\nInputs:\n${JSON.stringify(st.last.input, null, 2)}\n\nResult:\n${JSON.stringify(st.last.result, null, 2)}`.slice(
        0,
        190000,
      );
    const body = h(
      "div",
      null,
      h(
        "p",
        null,
        "This stores the inputs and result as a numbered, tamper-evident version in your portfolio.",
      ),
      h(
        "label",
        { class: "label", for: "ev-note" },
        "Note ",
        h("span", { class: "opt" }, "(optional)"),
      ),
      h("input", { class: "input", id: "ev-note", placeholder: "What does this show?" }),
    );
    openModal({
      title: "Save as evidence",
      body,
      actions: [
        { label: "Cancel" },
        {
          label: "Save evidence",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            try {
              const r = await api.run("EVL-004", {
                action: "submit",
                taskId: `${id}-practice`,
                content,
                note: body.querySelector("#ev-note").value || `Submitted from ${id}`,
                maxVersions: 10,
              });
              close();
              toastOk(
                `Evidence saved (version ${r.result.version})`,
                `Receipt ${r.result.receipt}`,
              );
            } catch (er) {
              toastFail("Not saved", er.message);
            }
            return false;
          },
        },
      ],
    });
  }

  // ---- tabs ----
  const panels = {
    run: h("div", { class: "wb" }),
    history: h("div", { hidden: true }),
    notes: h("div", { hidden: true }),
    about: h("div", { hidden: true }),
  };
  const formCard = h(
    "div",
    { class: "card wb-form" },
    h("div", { class: "card-head" }, h("h2", null, "Inputs"), dirty),
    h(
      "div",
      { class: "card-body" },
      h(
        "div",
        { class: "field" },
        h("label", { class: "label" }, "Presets"),
        h("div", { class: "preset-row" }, presetSel, savePresetBtn, delBtn),
      ),
      form.el,
    ),
    h("div", { class: "wb-actions" }, runBtn, resetBtn, lastBtn, status),
  );
  panels.run.append(formCard, h("div", { class: "stack" }, placeholder, resultCard));

  // history
  const histHost = h("div");
  function refreshRuns() {
    api
      .history({ feature: id, limit: 25 })
      .then((r) => {
        st.runs = r.items;
        drawHistory();
      })
      .catch(() => {});
  }
  function drawHistory() {
    histHost.replaceChildren(
      st.runs.length
        ? h(
            "div",
            { class: "card" },
            st.runs.map((r) =>
              h(
                "div",
                {
                  class: ["run-row", !r.ok && "fail"],
                  tabindex: 0,
                  role: "button",
                  onClick: () => loadRun(r),
                  onKeydown: (e) => {
                    if (e.key === "Enter") loadRun(r);
                  },
                },
                h("span", { class: "status", "aria-label": r.ok ? "succeeded" : "failed" }),
                h(
                  "div",
                  { style: { minWidth: 0 } },
                  h(
                    "div",
                    { class: "truncate" },
                    r.ok ? r.summary?.preview || r.summary?.kind || "Completed" : r.error,
                  ),
                  h(
                    "div",
                    { class: "small mut truncate mono" },
                    Object.entries(r.input)
                      .map(([k, v]) => `${k}=${String(v).replace(/\s+/g, " ").slice(0, 24)}`)
                      .join("  "),
                  ),
                ),
                h("div", { class: "when" }, relTime(r.at), h("div", null, duration(r.ms))),
              ),
            ),
          )
        : emptyState({
            iconName: "history",
            title: "No runs of this feature yet",
            body: "Each run you make is kept here so you can reload its inputs.",
          }),
    );
  }
  function loadRun(r) {
    form.setValues(r.input);
    updateDirty();
    setTab("run");
    status.textContent = `Loaded inputs from ${dateTime(r.at)}.`;
    if (r.truncated)
      toastWarn(
        "Long inputs were shortened in the log",
        "Check any large text fields before you run again.",
      );
  }
  panels.history.append(histHost);
  drawHistory();

  // notes
  const notesHost = h("div", { class: "stack" });
  function drawNotes() {
    const editor = h("textarea", {
      class: "textarea",
      rows: 3,
      placeholder: "Add a note about this feature (Markdown supported)…",
      "aria-label": "New note",
    });
    const add = h(
      "button",
      {
        class: "btn primary",
        onClick: async () => {
          const body = editor.value.trim();
          if (body.length < 3) return;
          try {
            const n = await api.createNote({
              featureId: id,
              title: body.split("\n")[0].slice(0, 80),
              body,
              tags: [],
            });
            st.notes = [n, ...st.notes];
            editor.value = "";
            drawNotes();
            toastOk("Note saved");
          } catch (e) {
            toastFail("Could not save note", e.message);
          }
        },
      },
      "Add note",
    );
    notesHost.replaceChildren(
      h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-body stack-sm" },
          editor,
          h(
            "div",
            { class: "row" },
            add,
            h("a", { class: "btn ghost", href: `#/journal?feature=${id}` }, "Open in journal"),
          ),
        ),
      ),
      ...(st.notes.length
        ? st.notes.map((n) =>
            h(
              "div",
              { class: ["card", "note-card", n.pinned && "pinned"] },
              h("h3", null, n.title),
              h("div", { class: "note-body" }, renderMarkdown(n.body)),
              h("div", { class: "small mut" }, relTime(n.updatedAt)),
            ),
          )
        : [h("p", { class: "mut" }, "No notes for this feature yet.")]),
    );
  }
  panels.notes.append(notesHost);
  drawNotes();

  // about
  panels.about.append(
    h(
      "div",
      { class: "grid cols-2" },
      h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, "About this feature")),
        h(
          "div",
          { class: "card-body stack" },
          h("p", null, f.summary),
          f.partial &&
            h("div", { class: "callout warn" }, h("strong", null, "Known limitation"), f.partial),
          f.untested &&
            h(
              "div",
              { class: "callout" },
              h("strong", null, "Awaiting browser testing"),
              `Everything here is built and tested on the server. Still outstanding: ${f.untested}`,
            ),
          f.stateful &&
            h(
              "div",
              { class: "callout" },
              h("strong", null, "Remembers state"),
              "This feature keeps its own data between runs, so repeat runs build on earlier ones.",
            ),
          f.auto &&
            h(
              "div",
              { class: "callout" },
              h("strong", null, "Also runs automatically"),
              `The platform runs this on a schedule (every ${f.auto.every}).`,
            ),
          h("h4", null, "Inputs"),
          h(
            "ul",
            null,
            f.fields.map((x) =>
              h(
                "li",
                null,
                h("code", null, x.name),
                ` · ${x.type}${x.label && x.label !== x.name ? ` · ${x.label}` : ""}`,
              ),
            ),
          ),
        ),
      ),
      h(
        "div",
        { class: "stack" },
        h(
          "div",
          { class: "card" },
          h("div", { class: "card-head" }, h("h2", null, "In your learning tracks")),
          f.tracks.length
            ? h(
                "ul",
                { class: "list" },
                f.tracks.map((t) =>
                  h(
                    "a",
                    { class: "list-item", href: `#/tracks/${t.id}` },
                    h(
                      "div",
                      { class: "grow" },
                      h("div", { class: "title" }, t.title),
                      h("div", { class: "meta" }, `Step ${t.step} of ${t.of}`),
                    ),
                  ),
                ),
              )
            : h(
                "div",
                { class: "card-body mut" },
                "Not part of a track yet. You can still practise it any time.",
              ),
        ),
        h(
          "div",
          { class: "card" },
          h("div", { class: "card-head" }, h("h2", null, "Spaced review")),
          h(
            "div",
            { class: "card-body" },
            st.review
              ? h(
                  "div",
                  { class: "stack-sm" },
                  h("div", null, "Next review: ", h("strong", null, st.review.due)),
                  h(
                    "div",
                    { class: "small mut" },
                    `Repetitions ${st.review.reps} · interval ${st.review.interval} day(s) · ease ${st.review.ease}`,
                  ),
                )
              : h(
                  "span",
                  { class: "mut" },
                  "Run this feature once and it joins your review queue.",
                ),
          ),
        ),
      ),
    ),
  );

  function setTab(t) {
    st.tab = t;
    for (const [k, el] of Object.entries(panels)) el.hidden = k !== t;
    tabBar.replaceWith((tabBar = makeTabs()));
    setQuery({ ...(t !== "run" ? { tab: t } : {}), ...(ctx.query.i ? { i: ctx.query.i } : {}) });
  }
  const makeTabs = () =>
    tabs(
      [
        { id: "run", label: "Workbench" },
        { id: "history", label: "History", count: st.runs.length || null },
        { id: "notes", label: "Notes", count: st.notes.length || null },
        { id: "about", label: "About" },
      ],
      st.tab,
      setTab,
    );
  let tabBar = makeTabs();
  for (const [k, el] of Object.entries(panels)) el.hidden = k !== st.tab;

  // ---- header ----
  const favBtn = h(
    "button",
    {
      class: "btn fav-btn",
      "aria-pressed": String(st.favourite),
      onClick: async () => {
        const on = favBtn.getAttribute("aria-pressed") !== "true";
        favBtn.setAttribute("aria-pressed", String(on));
        try {
          await queueable("favourite", { featureId: id, on }, () => api.favourite(id, on));
          st.favourite = on;
        } catch (e) {
          favBtn.setAttribute("aria-pressed", String(!on));
          toastFail("Could not update favourites", e.message);
        }
      },
    },
    icon("star", { size: 16 }),
    "Favourite",
  );
  const helpBtn = h(
    "button",
    {
      class: "btn",
      onClick: async () => {
        const lastRun = st.runs[0];
        const r = await askHelpDialog({
          featureId: id,
          runId: lastRun?.id || null,
          hint:
            status.textContent && /reject|Invalid|must|Not/i.test(status.textContent)
              ? `My last run said: ${status.textContent}\n\n`
              : "",
        });
        if (r) navigate(`/help-requests/${r.id}`);
      },
    },
    icon("help", { size: 16 }),
    "Ask for help",
  );
  const colBtn = h(
    "button",
    { class: "btn", onClick: () => collectionPicker(id) },
    icon("layers", { size: 16 }),
    "Collections",
  );
  const timerBtn = h(
    "button",
    {
      class: "btn",
      onClick: () => {
        startTimer(id);
        toastOk("Study timer started");
      },
    },
    icon("clock", { size: 16 }),
    "Start timer",
  );
  const nav = h(
    "div",
    { class: "btn-group" },
    h(
      "a",
      {
        class: ["btn", !f.prev && "ghost"],
        href: f.prev ? `#/feature/${f.prev.id}` : null,
        "aria-disabled": String(!f.prev),
        title: f.prev ? `${f.prev.id} ${f.prev.title}` : "First in this lab",
      },
      icon("chevron-left", { size: 14 }),
      "Prev",
    ),
    h(
      "a",
      {
        class: ["btn", !f.next && "ghost"],
        href: f.next ? `#/feature/${f.next.id}` : null,
        "aria-disabled": String(!f.next),
        title: f.next ? `${f.next.id} ${f.next.title}` : "Last in this lab",
      },
      "Next",
      icon("chevron-right", { size: 14 }),
    ),
  );
  const inter = INTERACTIVE[id]
    ? h(
        "a",
        { class: "btn", href: INTERACTIVE[id][0] },
        icon("globe", { size: 16 }),
        INTERACTIVE[id][1],
      )
    : null;

  const unbind = bind("mod+enter", "Run the feature on this page", () => run(), {
    allowTyping: true,
    group: "Workbench",
  });
  const head = pageHead({
    title: `${f.id} · ${f.title}`,
    sub: f.summary,
    crumbs: [
      { label: "Labs", href: "#/labs" },
      { label: labName(f.lab), href: `#/labs/${f.lab}` },
      { label: f.id },
    ],
    actions: [inter, favBtn, colBtn, timerBtn, helpBtn, nav],
  });
  const wrap = h(
    "div",
    { class: "page wide" },
    head,
    tabBar,
    panels.run,
    panels.history,
    panels.notes,
    panels.about,
  );
  cleanups.push(unbind, () => saveDraft.flush(form.getValues()));
  if (shared) {
    status.textContent = "Inputs loaded from a shared link. Press Run to see the result.";
  }
  setTimeout(() => form.focusFirst?.(), 50);
  return wrap;
}

export function dispose() {
  const fns = cleanups;
  cleanups = [];
  for (const fn of fns) {
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
  }
}
