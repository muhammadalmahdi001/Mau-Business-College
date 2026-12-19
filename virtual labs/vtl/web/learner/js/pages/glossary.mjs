import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { GLOSSARY, glossaryLabs, letterOf } from "../data/glossary.mjs";
import { labName, labShort } from "../lib/format.mjs";
import { setQuery } from "../lib/router.mjs";
import { debounce } from "../lib/util.mjs";
import { pageHead, emptyState } from "../components/ui.mjs";

export const title = "Glossary";

const norm = (s) => String(s).normalize("NFKD").toLowerCase();

export function render(ctx) {
  const state = {
    q: ctx.query.q || "",
    lab: ctx.query.lab || "ALL",
    mode: "list",
    card: 0,
    show: false,
    deck: [],
  };
  const wrap = h("div", { class: "page narrow" });
  const body = h("div");
  const search = h("input", {
    class: "input",
    type: "search",
    value: state.q,
    placeholder: "Search terms and definitions…",
    "aria-label": "Search glossary",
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
    ...glossaryLabs().map((l) => h("option", { value: l, selected: l === state.lab }, labName(l))),
  );
  const sync = () =>
    setQuery({
      ...(state.q ? { q: state.q } : {}),
      ...(state.lab !== "ALL" ? { lab: state.lab } : {}),
    });
  const filtered = () =>
    GLOSSARY.filter(
      (g) =>
        (state.lab === "ALL" || g.lab === state.lab) &&
        (!state.q || norm(`${g.term} ${g.aka.join(" ")} ${g.def}`).includes(norm(state.q))),
    ).sort((a, b) => a.term.localeCompare(b.term));

  function entry(g) {
    return h(
      "div",
      { class: "card", id: `term-${g.term.replace(/\W+/g, "-")}` },
      h(
        "div",
        { class: "card-body stack-sm" },
        h(
          "div",
          { class: "row between" },
          h("h3", null, g.term),
          h("span", { class: "badge brand" }, labShort(g.lab)),
        ),
        g.aka.length ? h("div", { class: "small mut" }, `Also: ${g.aka.join(", ")}`) : null,
        h("p", { style: { margin: 0 } }, g.def),
        h(
          "div",
          null,
          h(
            "a",
            { class: "btn sm", href: `#/feature/${g.feature}` },
            icon("flask", { size: 13 }),
            `Practise in ${g.feature}`,
          ),
        ),
      ),
    );
  }

  function drawList() {
    const list = filtered();
    if (!list.length)
      return emptyState({
        iconName: "search",
        title: "No terms match",
        body: "Try a different word, or switch lab.",
      });
    const groups = new Map();
    for (const g of list) {
      const k = letterOf(g.term);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(g);
    }
    return h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "chips" },
        [...groups.keys()].map((k) =>
          h(
            "a",
            {
              class: "chip",
              href: `#/glossary${state.q ? `?q=${encodeURIComponent(state.q)}` : ""}`,
              onClick: (e) => {
                e.preventDefault();
                document
                  .getElementById(`letter-${k}`)
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              },
            },
            k,
          ),
        ),
      ),
      ...[...groups].map(([k, items]) =>
        h(
          "section",
          { id: `letter-${k}`, class: "stack-sm" },
          h("h4", null, k),
          ...items.map(entry),
        ),
      ),
      h("p", { class: "small mut" }, `${list.length} term${list.length === 1 ? "" : "s"}`),
    );
  }

  function newDeck() {
    const list = filtered();
    state.deck = list
      .map((g) => ({ g, r: Math.random() }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.g);
    state.card = 0;
    state.show = false;
  }
  function drawCards() {
    if (!state.deck.length) newDeck();
    if (!state.deck.length)
      return emptyState({
        iconName: "book",
        title: "Nothing to study",
        body: "Pick a lab that has terms.",
      });
    const g = state.deck[state.card];
    const done = state.card >= state.deck.length - 1;
    return h(
      "div",
      { class: "stack" },
      h("div", { class: "small mut center" }, `Card ${state.card + 1} of ${state.deck.length}`),
      h(
        "div",
        { class: "card flashcard" },
        h("div", { class: "fid" }, labName(g.lab)),
        h("h2", null, g.term),
        state.show
          ? h(
              "div",
              null,
              h("p", null, g.def),
              h(
                "a",
                { class: "btn sm", href: `#/feature/${g.feature}` },
                `Practise in ${g.feature}`,
              ),
            )
          : h(
              "button",
              {
                class: "btn primary lg",
                onClick: () => {
                  state.show = true;
                  draw();
                },
              },
              "Show definition",
            ),
      ),
      h(
        "div",
        { class: "row", style: { justifyContent: "center" } },
        h(
          "button",
          {
            class: "btn",
            disabled: state.card === 0,
            onClick: () => {
              state.card--;
              state.show = false;
              draw();
            },
          },
          icon("chevron-left", { size: 14 }),
          "Previous",
        ),
        h(
          "button",
          {
            class: "btn",
            onClick: () => {
              newDeck();
              draw();
            },
          },
          icon("repeat", { size: 14 }),
          "Shuffle",
        ),
        h(
          "button",
          {
            class: "btn primary",
            disabled: done,
            onClick: () => {
              state.card++;
              state.show = false;
              draw();
            },
          },
          "Next",
          icon("chevron-right", { size: 14 }),
        ),
      ),
    );
  }

  function draw() {
    wrap.replaceChildren(
      pageHead({
        title: "Glossary",
        sub: "Plain-language meanings for the terms you meet in the labs.",
        actions: [
          h(
            "div",
            { class: "btn-group" },
            h(
              "button",
              {
                class: "btn",
                "aria-pressed": String(state.mode === "list"),
                onClick: () => {
                  state.mode = "list";
                  draw();
                },
              },
              "List",
            ),
            h(
              "button",
              {
                class: "btn",
                "aria-pressed": String(state.mode === "cards"),
                onClick: () => {
                  state.mode = "cards";
                  newDeck();
                  draw();
                },
              },
              "Flashcards",
            ),
          ),
        ],
      }),
      h("div", { class: "filters" }, search, labSel),
      state.mode === "list" ? drawList() : drawCards(),
    );
    search.focus?.();
    const v = search.value;
    search.setSelectionRange?.(v.length, v.length);
  }
  search.addEventListener(
    "input",
    debounce(() => {
      state.q = search.value;
      sync();
      if (state.mode === "cards") newDeck();
      draw();
    }, 200),
  );
  draw();
  search.blur?.();
  return wrap;
}
