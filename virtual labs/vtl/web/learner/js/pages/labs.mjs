// Lab catalogue. Route /labs shows every feature; /labs/:lab pre-selects a lab.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { setQuery, navigate } from "../lib/router.mjs";
import { debounce } from "../lib/util.mjs";
import { labName, labShort, plural, relTime, num } from "../lib/format.mjs";
import { recents } from "../lib/storage.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";
import { fail } from "../lib/toast.mjs";
import { queueable } from "../lib/offline.mjs";

const FILTERS = [
  ["all", "All"],
  ["new", "Not tried"],
  ["tried", "Tried"],
  ["favourites", "Favourites"],
  ["due", "Review due"],
];
const SORTS = [
  ["id", "Code"],
  ["title", "Title"],
  ["runs", "Most run"],
  ["recent", "Recently run"],
];
const PAGE = 48;

export const title = (ctx) => (ctx.params.lab ? `${labName(ctx.params.lab)} lab` : "Labs");

function card(f, onFav) {
  const fav = h(
    "button",
    {
      class: "btn sm icon ghost fav-btn",
      "aria-pressed": String(f.favourite),
      "aria-label": f.favourite ? `Remove ${f.id} from favourites` : `Add ${f.id} to favourites`,
      onClick: async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const on = fav.getAttribute("aria-pressed") !== "true";
        fav.setAttribute("aria-pressed", String(on));
        try {
          await onFav(f, on);
        } catch (er) {
          fav.setAttribute("aria-pressed", String(!on));
          fail("Could not update favourites", er.message);
        }
      },
    },
    icon("star", { size: 16 }),
  );
  return h(
    "div",
    {
      class: "card link feature-card",
      onClick: () => navigate(`/feature/${f.id}`),
      tabindex: 0,
      role: "link",
      "aria-label": `${f.id} ${f.title}`,
      onKeydown: (e) => {
        if (e.key === "Enter") navigate(`/feature/${f.id}`);
      },
    },
    fav,
    h(
      "div",
      { class: "fc-id" },
      f.id,
      f.untested &&
        h(
          "span",
          {
            class: "badge",
            title: "Coded and tested on the server; its browser page has not been tested yet",
            style: { marginLeft: "6px" },
          },
          "beta",
        ),
    ),
    h("h3", null, f.title),
    h("p", null, f.summary),
    h(
      "div",
      { class: "fc-foot" },
      h("span", { class: "badge brand" }, labShort(f.lab)),
      f.runs
        ? h("span", { class: "badge ok" }, plural(f.runs, "run"))
        : h("span", { class: "badge" }, "New"),
      f.dueReview && h("span", { class: "badge accent" }, "Review due"),
      f.stateful &&
        h("span", { class: "badge info", title: "Remembers state between runs" }, "stateful"),
      f.auto && h("span", { class: "badge", title: "Also runs automatically" }, "auto"),
      f.lastAt && h("span", { class: "spacer" }),
      f.lastAt && h("span", null, relTime(f.lastAt)),
    ),
  );
}

export async function render(ctx) {
  const state = {
    lab: ctx.params.lab || ctx.query.lab || "ALL",
    q: ctx.query.q || "",
    filter: ctx.query.filter || "all",
    sort: ctx.query.sort || "id",
    offset: 0,
    total: 0,
    labs: [],
  };
  const wrap = h("div", { class: "page" });
  const grid = h("div", { class: "grid cols-auto", "aria-live": "polite" });
  const labTabs = h("div", { class: "lab-tabs", role: "group", "aria-label": "Filter by lab" });
  const count = h("span", { class: "small mut", role: "status" });
  const pager = h("div", { class: "pager" });
  const search = h("input", {
    class: "input",
    type: "search",
    placeholder: "Search by code, title or topic…",
    value: state.q,
    "aria-label": "Search features",
    list: "recent-searches",
  });
  const recentList = h(
    "datalist",
    { id: "recent-searches" },
    recents.list("labs").map((r) => h("option", { value: r })),
  );
  const filterSel = h(
    "select",
    { class: "select", "aria-label": "Show" },
    FILTERS.map(([v, l]) => h("option", { value: v, selected: v === state.filter }, l)),
  );
  const sortSel = h(
    "select",
    { class: "select", "aria-label": "Sort by" },
    SORTS.map(([v, l]) => h("option", { value: v, selected: v === state.sort }, `Sort: ${l}`)),
  );
  let seq = 0;

  async function load() {
    const my = ++seq;
    grid.setAttribute("aria-busy", "true");
    try {
      const r = await api.catalogue(
        {
          lab: state.lab,
          q: state.q,
          filter: state.filter === "all" ? "" : state.filter,
          sort: state.sort,
          limit: PAGE,
          offset: state.offset,
        },
        { signal: ctx.signal },
      );
      if (my !== seq) return;
      state.total = r.total;
      state.labs = r.labs;
      drawTabs();
      drawGrid(r.items);
      drawPager();
    } catch (e) {
      if (my !== seq || ctx.signal.aborted) return;
      grid.replaceChildren(
        h("div", { class: "callout bad", style: { gridColumn: "1 / -1" } }, e.message),
      );
    } finally {
      grid.removeAttribute("aria-busy");
    }
  }
  function sync() {
    setQuery({
      ...(state.lab !== "ALL" && !ctx.params.lab ? { lab: state.lab } : {}),
      ...(state.q ? { q: state.q } : {}),
      ...(state.filter !== "all" ? { filter: state.filter } : {}),
      ...(state.sort !== "id" ? { sort: state.sort } : {}),
    });
  }
  const reload = () => {
    state.offset = 0;
    sync();
    load();
  };

  function drawTabs() {
    const all = state.labs.reduce((n, l) => n + l.total, 0);
    const tab = (lab, label, n) =>
      h(
        "button",
        {
          class: "chip",
          "aria-pressed": String(state.lab === lab),
          onClick: () => {
            state.lab = lab;
            if (ctx.params.lab) navigate(lab === "ALL" ? "/labs" : `/labs/${lab}`);
            else reload();
          },
        },
        label,
        h("span", { class: "count mut" }, n),
      );
    labTabs.replaceChildren(
      tab("ALL", "All labs", all),
      ...state.labs.map((l) => tab(l.lab, labShort(l.lab), l.total)),
    );
  }
  function drawGrid(items) {
    count.textContent = `${num(state.total)} feature${state.total === 1 ? "" : "s"}`;
    if (!items.length) {
      grid.replaceChildren(
        h(
          "div",
          { style: { gridColumn: "1 / -1" } },
          emptyState({
            iconName: "search",
            title: "No features match",
            body: "Try a shorter search, or clear the filters.",
            action: h(
              "button",
              {
                class: "btn",
                onClick: () => {
                  state.q = "";
                  state.filter = "all";
                  search.value = "";
                  filterSel.value = "all";
                  reload();
                },
              },
              "Clear filters",
            ),
          }),
        ),
      );
      return;
    }
    grid.replaceChildren(
      ...items.map((f) =>
        card(f, async (feat, on) => {
          await queueable("favourite", { featureId: feat.id, on }, () =>
            api.favourite(feat.id, on),
          );
          feat.favourite = on;
        }),
      ),
    );
  }
  function drawPager() {
    const pages = Math.ceil(state.total / PAGE);
    const cur = Math.floor(state.offset / PAGE);
    pager.replaceChildren(
      ...(pages > 1
        ? [
            h(
              "button",
              {
                class: "btn",
                disabled: cur === 0,
                onClick: () => {
                  state.offset = (cur - 1) * PAGE;
                  load();
                  wrap.scrollIntoView();
                },
              },
              icon("chevron-left", { size: 14 }),
              "Previous",
            ),
            h("span", { class: "mut-2" }, `Page ${cur + 1} of ${pages}`),
            h(
              "button",
              {
                class: "btn",
                disabled: cur >= pages - 1,
                onClick: () => {
                  state.offset = (cur + 1) * PAGE;
                  load();
                  wrap.scrollIntoView();
                },
              },
              "Next",
              icon("chevron-right", { size: 14 }),
            ),
          ]
        : []),
    );
  }

  const debounced = debounce(() => {
    recents.add("labs", state.q);
    reload();
  }, 250);
  search.addEventListener("input", () => {
    state.q = search.value;
    debounced();
  });
  filterSel.addEventListener("change", () => {
    state.filter = filterSel.value;
    reload();
  });
  sortSel.addEventListener("change", () => {
    state.sort = sortSel.value;
    reload();
  });

  const heading = ctx.params.lab
    ? {
        title: `${labName(ctx.params.lab)}`,
        sub: `Every practice feature in the ${ctx.params.lab} lab.`,
        crumbs: [{ label: "Labs", href: "#/labs" }, { label: ctx.params.lab }],
      }
    : {
        title: "Labs",
        sub: "Pick a feature and run it. Nothing you do here affects official results.",
      };
  wrap.append(
    pageHead(heading),
    h(
      "div",
      { class: "filters" },
      search,
      recentList,
      filterSel,
      sortSel,
      h("span", { class: "spacer" }),
      count,
    ),
    labTabs,
    grid,
    pager,
  );
  await load();
  return wrap;
}
