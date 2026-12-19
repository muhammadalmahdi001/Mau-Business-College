// Collections: the learner's own ordered lists of features ("Exam revision", "Subnetting drills").
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { promptDialog, confirmDialog } from "../lib/modal.mjs";
import { ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { labShort } from "../lib/format.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Collections";

export async function render() {
  let { collections } = await api.collections();
  const cat = (await api.catalogue({ limit: 500 })).items;
  const wrap = h("div", { class: "page" });
  const reload = async () => {
    collections = (await api.collections()).collections;
    draw();
  };

  async function create() {
    const name = await promptDialog({
      title: "New collection",
      label: "Name",
      placeholder: "e.g. Exam revision",
      validate: (v) => (v ? null : "Give it a name"),
    });
    if (!name) return;
    try {
      await api.createCollection(name);
      toastOk("Collection created");
      await reload();
    } catch (e) {
      toastFail("Could not create", e.message);
    }
  }
  async function rename(c) {
    const name = await promptDialog({
      title: "Rename collection",
      label: "Name",
      value: c.name,
      validate: (v) => (v ? null : "Give it a name"),
    });
    if (!name || name === c.name) return;
    try {
      await api.updateCollection(c.id, { name });
      await reload();
    } catch (e) {
      toastFail("Could not rename", e.message);
    }
  }
  async function move(c, i, d) {
    const order = c.features.map((f) => f.id);
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    [order[i], order[j]] = [order[j], order[i]];
    try {
      await api.updateCollection(c.id, { order });
      await reload();
    } catch (e) {
      toastFail("Could not reorder", e.message);
    }
  }

  function card(c) {
    const input = h("input", {
      class: "input",
      list: `dl-${c.id}`,
      placeholder: "Add a feature, e.g. IPL-003",
      "aria-label": `Add a feature to ${c.name}`,
      style: { maxWidth: "260px" },
    });
    const add = async () => {
      const id = input.value.trim().toUpperCase().split(/\s/)[0];
      if (!id) return;
      try {
        await api.updateCollection(c.id, { add: [id] });
        await reload();
      } catch (e) {
        toastFail("Could not add", e.message);
      }
    };
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") add();
    });
    return h(
      "div",
      { class: "card" },
      h(
        "div",
        { class: "card-head" },
        h("h2", null, c.name),
        h(
          "span",
          { class: "badge" },
          `${c.features.length} feature${c.features.length === 1 ? "" : "s"}`,
        ),
        c.features[0] &&
          h(
            "a",
            { class: "btn sm primary", href: `#/feature/${c.features[0].id}` },
            icon("play", { size: 13 }),
            "Start",
          ),
        h(
          "button",
          {
            class: "btn sm ghost icon",
            "aria-label": `Rename ${c.name}`,
            onClick: () => rename(c),
          },
          icon("edit", { size: 14 }),
        ),
        h(
          "button",
          {
            class: "btn sm ghost icon",
            "aria-label": `Delete ${c.name}`,
            onClick: async () => {
              if (
                await confirmDialog({
                  title: "Delete collection?",
                  message: `“${c.name}” will be removed. The features themselves are not affected.`,
                  confirmLabel: "Delete",
                  danger: true,
                })
              ) {
                try {
                  await api.deleteCollection(c.id);
                  await reload();
                } catch (e) {
                  toastFail("Could not delete", e.message);
                }
              }
            },
          },
          icon("trash", { size: 14 }),
        ),
      ),
      c.features.length
        ? h(
            "ol",
            { class: "list", style: { listStyle: "none" } },
            c.features.map((f, i) =>
              h(
                "li",
                { class: "list-item" },
                h("span", { class: "badge brand" }, labShort(f.lab)),
                h(
                  "a",
                  { class: "grow", href: `#/feature/${f.id}` },
                  h("span", { class: "mono" }, f.id),
                  ` ${f.title}`,
                ),
                h(
                  "button",
                  {
                    class: "btn sm icon ghost",
                    "aria-label": `Move ${f.id} up`,
                    disabled: i === 0,
                    onClick: () => move(c, i, -1),
                  },
                  icon("chevron-up", { size: 14 }),
                ),
                h(
                  "button",
                  {
                    class: "btn sm icon ghost",
                    "aria-label": `Move ${f.id} down`,
                    disabled: i === c.features.length - 1,
                    onClick: () => move(c, i, 1),
                  },
                  icon("chevron-down", { size: 14 }),
                ),
                h(
                  "button",
                  {
                    class: "btn sm icon ghost",
                    "aria-label": `Remove ${f.id}`,
                    onClick: async () => {
                      try {
                        await api.updateCollection(c.id, { remove: [f.id] });
                        await reload();
                      } catch (e) {
                        toastFail("Could not remove", e.message);
                      }
                    },
                  },
                  icon("x", { size: 14 }),
                ),
              ),
            ),
          )
        : h(
            "div",
            { class: "card-body mut" },
            "Empty. Add features below, or from any feature page.",
          ),
      h(
        "div",
        { class: "card-foot row" },
        h(
          "datalist",
          { id: `dl-${c.id}` },
          cat.map((f) => h("option", { value: f.id }, f.title)),
        ),
        input,
        h("button", { class: "btn sm", onClick: add }, icon("plus", { size: 13 }), "Add"),
      ),
    );
  }

  function draw() {
    wrap.replaceChildren(
      pageHead({
        title: "Collections",
        sub: "Your own ordered lists of features: revision sets, drills, things to try next.",
        actions: [
          h(
            "button",
            { class: "btn primary", onClick: create },
            icon("plus", { size: 14 }),
            "New collection",
          ),
        ],
      }),
      collections.length
        ? h("div", { class: "grid cols-2" }, collections.map(card))
        : emptyState({
            iconName: "layers",
            title: "No collections yet",
            body: "Group features you want to practise together. You can also add them from a feature page.",
            action: h("button", { class: "btn primary", onClick: create }, "Create one"),
          }),
    );
  }
  draw();
  return wrap;
}

/** Small dialog used from a feature page: tick the collections the feature should be in. */
export async function collectionPicker(featureId) {
  const { openModal } = await import("../lib/modal.mjs");
  let { collections } = await api.collections();
  const body = h("div", { class: "stack-sm" });
  const draw = () =>
    body.replaceChildren(
      ...(collections.length
        ? collections.map((c) =>
            h(
              "label",
              { class: "switch" },
              h("input", {
                type: "checkbox",
                checked: c.featureIds.includes(featureId),
                onChange: async (e) => {
                  try {
                    await api.updateCollection(
                      c.id,
                      e.target.checked ? { add: [featureId] } : { remove: [featureId] },
                    );
                    c.featureIds = e.target.checked
                      ? [...c.featureIds, featureId]
                      : c.featureIds.filter((x) => x !== featureId);
                  } catch (er) {
                    e.target.checked = !e.target.checked;
                    toastFail("Could not update", er.message);
                  }
                },
              }),
              h("span", { class: "track" }),
              h("span", null, `${c.name} (${c.featureIds.length})`),
            ),
          )
        : [h("p", { class: "mut" }, "You have no collections yet.")]),
      h(
        "button",
        {
          class: "btn sm",
          onClick: async () => {
            const n = await promptDialog({
              title: "New collection",
              label: "Name",
              validate: (v) => (v ? null : "Give it a name"),
            });
            if (!n) return;
            try {
              const c = await api.createCollection(n);
              await api.updateCollection(c.id, { add: [featureId] });
              collections = (await api.collections()).collections;
              draw();
            } catch (e) {
              toastFail("Could not create", e.message);
            }
          },
        },
        icon("plus", { size: 13 }),
        "New collection",
      ),
    );
  draw();
  openModal({
    title: `Add ${featureId} to a collection`,
    body,
    actions: [{ label: "Done", primary: true }],
  });
}
