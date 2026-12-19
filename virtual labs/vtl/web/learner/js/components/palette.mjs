// Command palette (Ctrl/⌘+K): jump to any page, lab feature, track or run an action.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { trapFocus } from "../lib/a11y.mjs";
import { navigate } from "../lib/router.mjs";
import { NAV } from "./layout.mjs";
import { labName } from "../lib/format.mjs";
import { recents } from "../lib/storage.mjs";

let open = false;
let featureCache = null;
let trackCache = null;

/** Subsequence scorer: prefix and word-start matches rank higher; returns -1 for no match. */
export function score(query, text) {
  const q = query.toLowerCase().trim();
  const t = text.toLowerCase();
  if (!q) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - t.length;
  const idx = t.indexOf(q);
  if (idx >= 0) return 600 - idx - t.length / 10;
  let ti = 0;
  let pts = 0;
  let streak = 0;
  for (const ch of q) {
    const j = t.indexOf(ch, ti);
    if (j < 0) return -1;
    streak = j === ti ? streak + 1 : 0;
    pts += 10 + streak * 5 + (j === 0 || " -_/".includes(t[j - 1]) ? 15 : 0) - Math.min(8, j - ti);
    ti = j + 1;
  }
  return pts;
}

async function loadFeatures() {
  if (featureCache) return featureCache;
  try {
    const r = await api.catalogue({ limit: 500 });
    featureCache = r.items.map((f) => ({
      kind: "Feature",
      label: `${f.id}  ${f.title}`,
      hint: labName(f.lab),
      iconName: "flask",
      run: () => navigate(`/feature/${f.id}`),
      search: `${f.id} ${f.title} ${f.lab} ${labName(f.lab)}`,
    }));
  } catch {
    featureCache = [];
  }
  return featureCache;
}

async function loadTracks() {
  if (trackCache) return trackCache;
  try {
    const r = await api.tracks();
    trackCache = r.tracks.map((t) => ({
      kind: "Track",
      label: t.title,
      hint: `${t.done}/${t.total} steps`,
      iconName: "route",
      run: () => navigate(`/tracks/${t.id}`),
      search: `${t.title} ${t.blurb}`,
    }));
  } catch {
    trackCache = [];
  }
  return trackCache;
}

export const resetPaletteCache = () => {
  featureCache = null;
  trackCache = null;
};

export async function openPalette(extraActions = []) {
  if (open) return;
  open = true;
  const pages = NAV.flatMap((s2) => s2.items).map((it) => ({
    kind: "Page",
    label: it.label(),
    iconName: it.icon,
    run: () => navigate(it.href.slice(1)),
    search: it.label(),
  }));
  const actions = [
    {
      kind: "Action",
      iconName: "search",
      label: "Search everything…",
      search: "search everything find notes glossary",
      run: () => navigate("/search"),
    },
    ...extraActions.map((a) => ({ kind: "Action", iconName: "zap", ...a, search: a.label })),
  ];
  let all = [...pages, ...actions];
  let sel = 0;
  let shown = [];
  const input = h("input", {
    type: "text",
    placeholder: "Search features, tracks, pages, actions…",
    role: "combobox",
    "aria-expanded": "true",
    "aria-controls": "palette-list",
    "aria-autocomplete": "list",
    autocomplete: "off",
    spellcheck: "false",
  });
  const list = h("ul", { id: "palette-list", role: "listbox" });
  const close = () => {
    open = false;
    release();
    backdrop.remove();
    document.removeEventListener("keydown", onKey, true);
  };
  const run = (item) => {
    recents.add("palette", input.value);
    close();
    item.run();
  };

  function draw() {
    const q = input.value;
    shown = (
      q
        ? all
            .map((x) => ({ x, s: score(q, x.search) }))
            .filter((r) => r.s >= 0)
            .sort((a, b) => b.s - a.s)
            .map((r) => r.x)
        : all.filter((x) => x.kind !== "Feature")
    ).slice(0, 40);
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.replaceChildren(
      ...(shown.length
        ? shown.map((it, i) =>
            h(
              "li",
              {
                role: "option",
                id: `pal-${i}`,
                "aria-selected": String(i === sel),
                onClick: () => run(it),
                onMousemove: () => {
                  if (sel !== i) {
                    sel = i;
                    mark();
                  }
                },
              },
              icon(it.iconName, { size: 16 }),
              h("span", null, it.label),
              it.hint && h("span", { class: "small mut" }, it.hint),
              h("span", { class: "kind" }, it.kind),
            ),
          )
        : [h("li", { class: "mut" }, "Nothing matches. Try a feature id such as IPL-003.")]),
    );
    input.setAttribute("aria-activedescendant", shown.length ? `pal-${sel}` : "");
  }
  function mark() {
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === sel)));
    list.children[sel]?.scrollIntoView({ block: "nearest" });
    input.setAttribute("aria-activedescendant", `pal-${sel}`);
  }
  function onKey(e) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      sel = Math.min(shown.length - 1, sel + 1);
      mark();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      sel = Math.max(0, sel - 1);
      mark();
    } else if (e.key === "Enter" && shown[sel]) {
      e.preventDefault();
      run(shown[sel]);
    }
  }
  const box = h(
    "div",
    { class: "palette", role: "dialog", "aria-modal": "true", "aria-label": "Command palette" },
    input,
    list,
    h(
      "div",
      { class: "foot" },
      h("span", null, h("kbd", null, "↑"), " ", h("kbd", null, "↓"), " move"),
      h("span", null, h("kbd", null, "Enter"), " open"),
      h("span", null, h("kbd", null, "Esc"), " close"),
    ),
  );
  const backdrop = h(
    "div",
    {
      class: "modal-backdrop",
      onMousedown: (e) => {
        if (e.target === backdrop) close();
      },
    },
    box,
  );
  document.body.append(backdrop);
  document.addEventListener("keydown", onKey, true);
  const release = trapFocus(box);
  input.addEventListener("input", () => {
    sel = 0;
    draw();
  });
  draw();
  input.focus();
  const [features, tracks] = await Promise.all([loadFeatures(), loadTracks()]);
  if (!open) return;
  all = [...pages, ...actions, ...tracks, ...features];
  draw();
}
