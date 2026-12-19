import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { renderMarkdown } from "../lib/markdown.mjs";
import { openModal, confirmDialog } from "../lib/modal.mjs";
import { debounce, download } from "../lib/util.mjs";
import { relTime, dateTime } from "../lib/format.mjs";
import { setQuery } from "../lib/router.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Journal";

export async function render(ctx) {
  const state = {
    q: ctx.query.q || "",
    tag: ctx.query.tag || "",
    feature: ctx.query.feature || "",
    notes: [],
    tags: [],
  };
  const grid = h("div", { class: "grid cols-2" });
  const tagBar = h("div", { class: "chips mb-3" });
  const search = h("input", {
    class: "input",
    type: "search",
    placeholder: "Search your notes…",
    value: state.q,
    "aria-label": "Search notes",
  });

  async function load() {
    const r = await api.notes({ q: state.q, tag: state.tag, feature: state.feature });
    state.notes = r.notes;
    state.tags = r.tags;
    draw();
  }
  const sync = () =>
    setQuery({
      ...(state.q ? { q: state.q } : {}),
      ...(state.tag ? { tag: state.tag } : {}),
      ...(state.feature ? { feature: state.feature } : {}),
    });

  function draw() {
    tagBar.replaceChildren(
      ...(state.feature
        ? [
            h(
              "button",
              {
                class: "chip on",
                onClick: () => {
                  state.feature = "";
                  sync();
                  load();
                },
              },
              `Feature ${state.feature} ✕`,
            ),
          ]
        : []),
      ...state.tags.slice(0, 16).map((t) =>
        h(
          "button",
          {
            class: "chip",
            "aria-pressed": String(state.tag === t.tag),
            onClick: () => {
              state.tag = state.tag === t.tag ? "" : t.tag;
              sync();
              load();
            },
          },
          `#${t.tag}`,
          h("span", { class: "count mut" }, t.count),
        ),
      ),
    );
    grid.replaceChildren(
      ...(state.notes.length
        ? state.notes.map(noteCard)
        : [
            h(
              "div",
              { style: { gridColumn: "1 / -1" } },
              emptyState({
                iconName: "book",
                title: state.q || state.tag ? "No notes match" : "Your journal is empty",
                body: "Write down formulas, mistakes and what finally made something click. Notes can be tied to a feature.",
                action: h(
                  "button",
                  { class: "btn primary", onClick: () => edit() },
                  "Write a note",
                ),
              }),
            ),
          ]),
    );
  }

  function noteCard(n) {
    return h(
      "div",
      { class: ["card", "note-card", n.pinned && "pinned"] },
      h(
        "div",
        { class: "row between" },
        h("h3", { class: "truncate" }, n.title),
        h(
          "button",
          {
            class: "btn sm icon ghost fav-btn",
            style: { position: "static" },
            "aria-pressed": String(n.pinned),
            "aria-label": n.pinned ? "Unpin note" : "Pin note",
            onClick: async () => {
              try {
                await api.updateNote(n.id, { pinned: !n.pinned });
                load();
              } catch (e) {
                toastFail("Could not pin", e.message);
              }
            },
          },
          icon("pin", { size: 15 }),
        ),
      ),
      h("div", { class: "note-body" }, renderMarkdown(n.body)),
      h(
        "div",
        { class: "row between small mut" },
        h(
          "span",
          { class: "chips" },
          n.featureId &&
            h("a", { class: "badge brand", href: `#/feature/${n.featureId}` }, n.featureId),
          n.tags.map((t) => h("span", { class: "tag" }, `#${t}`)),
        ),
        h("span", null, relTime(n.updatedAt)),
      ),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn sm", onClick: () => view(n) }, "Read"),
        h(
          "button",
          { class: "btn sm", onClick: () => edit(n) },
          icon("edit", { size: 13 }),
          "Edit",
        ),
        h(
          "button",
          {
            class: "btn sm ghost",
            onClick: async () => {
              if (
                await confirmDialog({
                  title: "Delete note?",
                  message: `“${n.title}” will be removed for good.`,
                  confirmLabel: "Delete",
                  danger: true,
                })
              ) {
                try {
                  await api.deleteNote(n.id);
                  toastOk("Note deleted");
                  load();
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

  function view(n) {
    openModal({
      title: n.title,
      wide: true,
      body: h(
        "div",
        null,
        h("div", { class: "small mut mb-3" }, `Updated ${dateTime(n.updatedAt)}`),
        renderMarkdown(n.body),
      ),
      actions: [
        {
          label: "Edit",
          onClick: () => {
            setTimeout(() => edit(n), 0);
          },
        },
        { label: "Close", primary: true },
      ],
    });
  }

  function edit(n) {
    const titleIn = h("input", {
      class: "input",
      id: "nt",
      value: n?.title || "",
      maxlength: 120,
      placeholder: "Title",
    });
    const body = h(
      "textarea",
      {
        class: "textarea mono",
        id: "nb",
        rows: 12,
        placeholder: "# Heading\n\nWrite in **Markdown**: lists, `code`, tables and links.",
      },
      n?.body || "",
    );
    const tags = h("input", {
      class: "input",
      id: "ng",
      value: (n?.tags || []).join(", "),
      placeholder: "tags, separated, by commas",
    });
    const feat = h("input", {
      class: "input",
      id: "nf",
      value: n?.featureId || state.feature || "",
      placeholder: "IPL-003 (optional)",
      pattern: "[A-Z]+-\\d+",
    });
    const preview = h("div", { class: "card card-body", style: { minHeight: "260px" } });
    const paint = () =>
      preview.replaceChildren(
        body.value.trim()
          ? renderMarkdown(body.value)
          : h("span", { class: "mut" }, "Preview appears here."),
      );
    body.addEventListener("input", debounce(paint, 150));
    paint();
    const err = h("div", { class: "field-error", role: "alert" });
    openModal({
      title: n ? "Edit note" : "New note",
      wide: true,
      body: h(
        "div",
        null,
        h("div", { class: "field" }, h("label", { class: "label", for: "nt" }, "Title"), titleIn),
        h(
          "div",
          { class: "editor-split" },
          h("div", { class: "field" }, h("label", { class: "label", for: "nb" }, "Note"), body),
          h("div", { class: "field" }, h("div", { class: "label" }, "Preview"), preview),
        ),
        h(
          "div",
          { class: "grid cols-2" },
          h("div", { class: "field" }, h("label", { class: "label", for: "ng" }, "Tags"), tags),
          h("div", { class: "field" }, h("label", { class: "label", for: "nf" }, "Feature"), feat),
        ),
        err,
      ),
      actions: [
        { label: "Cancel" },
        {
          label: "Save note",
          primary: true,
          keepOpen: true,
          onClick: async (e, close) => {
            const payload = {
              title: titleIn.value,
              body: body.value,
              tags: tags.value,
              featureId: feat.value.trim() || null,
            };
            try {
              n ? await api.updateNote(n.id, payload) : await api.createNote(payload);
              close();
              toastOk("Note saved");
              load();
            } catch (er) {
              err.textContent = er.message;
            }
            return false;
          },
        },
      ],
    });
  }

  search.addEventListener(
    "input",
    debounce(() => {
      state.q = search.value;
      sync();
      load();
    }, 250),
  );
  await load();
  const exportMd = () =>
    download(
      "vtl-journal.md",
      state.notes
        .map(
          (n) =>
            `# ${n.title}\n\n${n.featureId ? `*Feature: ${n.featureId}*  \n` : ""}${n.tags.length ? `*Tags: ${n.tags.join(", ")}*  \n` : ""}*Updated: ${n.updatedAt}*\n\n${n.body}\n`,
        )
        .join("\n---\n\n"),
      "text/markdown",
    );
  return h(
    "div",
    { class: "page" },
    pageHead({
      title: "Journal",
      sub: "Your private lab notebook. Markdown supported.",
      actions: [
        h(
          "button",
          { class: "btn", onClick: exportMd, disabled: !state.notes.length },
          icon("download", { size: 14 }),
          "Export",
        ),
        h(
          "button",
          { class: "btn primary", onClick: () => edit() },
          icon("plus", { size: 14 }),
          "New note",
        ),
      ],
    }),
    h("div", { class: "filters" }, search),
    tagBar,
    grid,
  );
}
