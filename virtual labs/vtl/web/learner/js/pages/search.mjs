// Search everything the learner can reach: features, tracks, quizzes, glossary terms and their own notes.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { GLOSSARY } from "../data/glossary.mjs";
import { labName, labShort, relTime } from "../lib/format.mjs";
import { plainPreview } from "../lib/markdown.mjs";
import { setQuery } from "../lib/router.mjs";
import { debounce } from "../lib/util.mjs";
import { recents } from "../lib/storage.mjs";
import { emptyState, pageHead } from "../components/ui.mjs";

export const title = "Search";
const norm = (s) => String(s).normalize("NFKD").toLowerCase();
const words = (q) => norm(q).split(/\s+/).filter(Boolean);
const hit = (q, ...fields) => {
  const hay = norm(fields.join(" "));
  return words(q).every((w) => hay.includes(w));
};

/** Split text around matches so they can be shown in <mark> without using innerHTML. */
export function highlight(text, q) {
  const ws = words(q).filter((w) => w.length > 1);
  if (!ws.length) return [text];
  const re = new RegExp(
    `(${ws.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "ig",
  );
  return String(text)
    .split(re)
    .map((part, i) => (i % 2 ? h("mark", null, part) : part));
}

export async function render(ctx) {
  const state = { q: ctx.query.q || "" };
  const [tracks, quizzes] = await Promise.all([api.tracks(), api.quizzes()]);
  const input = h("input", {
    class: "input",
    type: "search",
    value: state.q,
    placeholder: "Search features, tracks, quizzes, glossary and your notes…",
    "aria-label": "Search everything",
    list: "recent-all",
  });
  const recent = h(
    "datalist",
    { id: "recent-all" },
    recents.list("search").map((r) => h("option", { value: r })),
  );
  const out = h("div", { class: "stack" });
  let seq = 0;

  const section = (label, count, items) =>
    count
      ? h(
          "section",
          { class: "stack-sm" },
          h("h4", null, `${label} (${count})`),
          h("div", { class: "card" }, h("ul", { class: "list" }, items)),
        )
      : null;
  const row = (href, ico, titleNode, meta) =>
    h(
      "a",
      { class: "list-item", href },
      icon(ico, { size: 18 }),
      h(
        "div",
        { class: "grow" },
        h("div", { class: "title" }, titleNode),
        meta && h("div", { class: "meta" }, meta),
      ),
    );

  async function run() {
    const q = state.q.trim();
    const my = ++seq;
    setQuery(q ? { q } : {});
    if (q.length < 2) {
      out.replaceChildren(
        emptyState({
          iconName: "search",
          title: "Type at least two letters",
          body: "Search covers features, learning tracks, quizzes, the glossary and your own journal notes.",
        }),
      );
      return;
    }
    const [cat, notes] = await Promise.all([api.catalogue({ q, limit: 12 }), api.notes({ q })]);
    if (my !== seq) return;
    const trackHits = tracks.tracks.filter((t) => hit(q, t.title, t.blurb));
    const quizHits = quizzes.quizzes.filter((z) => hit(q, z.title));
    const termHits = GLOSSARY.filter((g) => hit(q, g.term, g.aka.join(" "), g.def));
    const total =
      cat.total + trackHits.length + quizHits.length + termHits.length + notes.notes.length;
    if (!total) {
      out.replaceChildren(
        emptyState({
          iconName: "search",
          title: `Nothing found for “${q}”`,
          body: "Try fewer words, or a feature code such as IPL-003.",
        }),
      );
      return;
    }
    out.replaceChildren(
      section("Features", cat.total, [
        ...cat.items.map((f) =>
          row(
            `#/feature/${f.id}`,
            "flask",
            [h("span", { class: "mono" }, f.id), " ", ...highlight(f.title, q)],
            `${labName(f.lab)} · ${f.summary.slice(0, 110)}`,
          ),
        ),
        cat.total > cat.items.length
          ? h(
              "a",
              { class: "list-item", href: `#/labs?q=${encodeURIComponent(q)}` },
              h("span", { class: "grow" }, `See all ${cat.total} in the catalogue`),
              icon("chevron-right", { size: 14 }),
            )
          : null,
      ]),
      section(
        "Learning tracks",
        trackHits.length,
        trackHits.map((t) =>
          row(
            `#/tracks/${t.id}`,
            "route",
            highlight(t.title, q),
            `${t.done}/${t.total} steps · ${t.blurb}`,
          ),
        ),
      ),
      section(
        "Quizzes",
        quizHits.length,
        quizHits.map((z) =>
          row(
            "#/quizzes",
            "help",
            highlight(z.title, q),
            z.best === null ? "Not taken" : `Best ${z.best}%`,
          ),
        ),
      ),
      section(
        "Glossary",
        termHits.length,
        termHits
          .slice(0, 10)
          .map((g) =>
            row(
              `#/glossary?q=${encodeURIComponent(g.term)}`,
              "bookmark",
              highlight(g.term, q),
              g.def,
            ),
          ),
      ),
      section(
        "Your notes",
        notes.notes.length,
        notes.notes
          .slice(0, 10)
          .map((n) =>
            row(
              `#/journal?q=${encodeURIComponent(q)}`,
              "book",
              highlight(n.title, q),
              `${plainPreview(n.body, 110)} · ${relTime(n.updatedAt)}`,
            ),
          ),
      ),
    );
    recents.add("search", q);
  }
  input.addEventListener(
    "input",
    debounce(() => {
      state.q = input.value;
      run();
    }, 250),
  );
  await run();
  setTimeout(() => input.focus(), 30);
  return h(
    "div",
    { class: "page narrow" },
    pageHead({
      title: "Search everything",
      sub: "One box for features, tracks, quizzes, glossary terms and your notes.",
    }),
    h("div", { class: "filters" }, input, recent),
    out,
  );
}
