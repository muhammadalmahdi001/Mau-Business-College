// Command palette: Ctrl+K (or Cmd+K) to jump to any screen, dataset, model or experiment.
import { h, get, mount, clear, session, isStaff } from "./kit.js";
import { datasetList, modelList } from "./forms.js";

const PAGES = [
  ["/", "Overview"],
  ["/datasets", "Datasets"],
  ["/train", "Train a model"],
  ["/train/train", "Train one model"],
  ["/train/tune", "Tune hyperparameters"],
  ["/train/automl", "AutoML"],
  ["/train/cv", "Compare algorithms"],
  ["/explore", "Explore"],
  ["/explore/cluster", "Cluster"],
  ["/explore/embed", "Embed and project"],
  ["/explore/anomaly", "Find anomalies"],
  ["/explore/forecast", "Forecast"],
  ["/explore/nlp", "Text analysis"],
  ["/explore/rl", "Reinforcement learning"],
  ["/explore/playground", "Neural network playground"],
  ["/explore/language", "Language model"],
  ["/evaluate", "Evaluate"],
  ["/evaluate/explain", "Explain a model"],
  ["/evaluate/drift", "Check for drift"],
  ["/evaluate/fairness", "Audit fairness"],
  ["/evaluate/batch", "Score a dataset"],
  ["/jobs", "Jobs"],
  ["/experiments", "Experiments"],
  ["/models", "Models"],
  ["/compare-models", "Compare models"],
  ["/algorithms", "Algorithms"],
  ["/tools", "Tools and notebook"],
];
const STAFF_PAGES = [["/admin", "Service admin"]];

let open = false;

function score(text, query) {
  const t = text.toLowerCase();
  if (!query) return 1;
  if (t.startsWith(query)) return 100 - t.length * 0.01;
  const at = t.indexOf(query);
  if (at >= 0) return 60 - at * 0.5;
  // all words present, in any order
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => t.includes(w))) return 30;
  // subsequence match
  let i = 0;
  for (const ch of t) if (ch === query[i]) i += 1;
  return i === query.length ? 10 : 0;
}

export function installPalette() {
  document.addEventListener("keydown", (event) => {
    const mod = event.ctrlKey || event.metaKey;
    if (mod && event.key.toLowerCase() === "k") {
      event.preventDefault();
      show();
    }
  });
}

export async function show() {
  if (open) return;
  open = true;
  const [datasets, models, experiments] = await Promise.all([
    datasetList().catch(() => []),
    modelList().catch(() => []),
    get("/experiments")
      .then((r) => r.experiments)
      .catch(() => []),
  ]);
  const entries = [
    ...[...PAGES, ...(isStaff() ? STAFF_PAGES : [])].map(([path, label]) => ({
      group: "Go to",
      label,
      hint: path,
      run: () => {
        location.hash = `#${path}`;
      },
    })),
    ...datasets.map((d) => ({
      group: "Datasets",
      label: d.name,
      hint: `${d.rows} rows`,
      run: () => {
        location.hash = `#/datasets/${d.id}`;
      },
    })),
    ...datasets.map((d) => ({
      group: "Train on a dataset",
      label: `Train on ${d.name}`,
      hint: d.target ? `target ${d.target}` : "choose a target",
      run: () => {
        location.hash = `#/train/train?dataset=${d.id}`;
      },
    })),
    ...models.map((m) => ({
      group: "Models",
      label: m.name,
      hint: `${m.algorithm}, v${m.latest}`,
      run: () => {
        location.hash = `#/models/${encodeURIComponent(m.name)}`;
      },
    })),
    ...experiments.map((e) => ({
      group: "Experiments",
      label: e.name,
      hint: `${e.runs} runs`,
      run: () => {
        location.hash = `#/experiments/${e.id}`;
      },
    })),
  ];

  const input = h("input", {
    type: "text",
    placeholder: "Type to find a screen, dataset, model or experiment",
    "aria-label": "Search",
    style: { fontSize: "16px", padding: "12px 14px" },
  });
  const list = h("div", { role: "listbox", style: { overflow: "auto", maxHeight: "52vh" } });
  let results = [];
  let cursor = 0;

  const close = () => {
    scrim.remove();
    open = false;
    document.removeEventListener("keydown", onKey, true);
  };
  const choose = (entry) => {
    close();
    entry?.run();
  };

  const draw = () => {
    const q = input.value.trim().toLowerCase();
    results = entries
      .map((e) => ({ e, s: score(`${e.label} ${e.hint}`, q) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 40)
      .map((r) => r.e);
    cursor = Math.min(cursor, Math.max(0, results.length - 1));
    clear(list);
    if (!results.length) {
      list.append(h("p", { class: "muted", style: { padding: "14px" } }, "Nothing matches."));
      return;
    }
    let lastGroup = "";
    results.forEach((entry, i) => {
      if (entry.group !== lastGroup) {
        list.append(
          h("div", { class: "small muted", style: { padding: "8px 14px 2px" } }, entry.group),
        );
        lastGroup = entry.group;
      }
      list.append(
        h(
          "div",
          {
            role: "option",
            "aria-selected": i === cursor ? "true" : "false",
            style: {
              padding: "7px 14px",
              cursor: "pointer",
              display: "flex",
              gap: "10px",
              background: i === cursor ? "var(--signal-wash)" : "transparent",
            },
            onmouseenter: () => {
              cursor = i;
              draw();
            },
            onclick: () => choose(entry),
          },
          h("span", { class: "grow" }, entry.label),
          h("span", { class: "muted small" }, entry.hint),
        ),
      );
    });
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  };

  const onKey = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      cursor = Math.min(results.length - 1, cursor + 1);
      draw();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      cursor = Math.max(0, cursor - 1);
      draw();
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(results[cursor]);
    }
  };
  document.addEventListener("keydown", onKey, true);
  input.addEventListener("input", () => {
    cursor = 0;
    draw();
  });

  const scrim = h(
    "div",
    {
      class: "scrim",
      style: { alignItems: "start", paddingTop: "12vh" },
      onmousedown: (e) => {
        if (e.target === scrim) close();
      },
    },
    h(
      "div",
      {
        class: "dialog",
        style: { width: "min(620px, 100%)" },
        role: "dialog",
        "aria-label": "Command palette",
      },
      h("div", { style: { padding: "10px", borderBottom: "1px solid var(--line)" } }, input),
      list,
      h(
        "div",
        {
          class: "small muted",
          style: { padding: "6px 14px", borderTop: "1px solid var(--line)" },
        },
        "Up and down to move, Enter to open, Esc to close",
      ),
    ),
  );
  document.getElementById("modal-root").append(scrim);
  draw();
  input.focus();
  void mount;
  void session;
}
