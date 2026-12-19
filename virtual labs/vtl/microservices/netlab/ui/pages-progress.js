// Learning progress: what has been solved, which topics need more work, what to try next, and the subnetting practice record.
import {
  h,
  get,
  mount,
  fmt,
  badge,
  card,
  stat,
  pageHead,
  empty,
  table,
  barList,
  callout,
  levelBadge,
  attempt,
  post,
  navigate,
} from "./kit.js";
import { catalogue, startScenario } from "./pages-home.js";

const LEVEL_ORDER = ["beginner", "intermediate", "advanced"];

export async function progressPage() {
  const [cat, progress, practice] = await Promise.all([
    catalogue(),
    get("/progress"),
    get("/practice/stats").catch(() => null),
  ]);
  const byId = Object.fromEntries(progress.scenarios.map((s) => [s.id, s]));
  const scenarios = cat.scenarios.map((s) => ({
    ...s,
    record: byId[s.id] || { attempts: 0, completed: false, best: null },
  }));

  const solved = scenarios.filter((s) => s.record.completed);
  const earned = solved.reduce((sum, s) => sum + (s.record.best?.score || 0), 0);
  const available = scenarios.reduce((sum, s) => sum + s.points, 0);
  const attempted = scenarios.filter((s) => s.record.attempts > 0);

  const page = h("div", { class: "page stack" });
  page.append(
    pageHead(
      "Your progress",
      "Built from your graded lab attempts and practice sets. Nothing here is estimated: every number comes from a graded result.",
      [h("a", { class: "btn primary", href: "#/labs" }, "Open the lab library")],
    ),
  );

  page.append(
    h(
      "div",
      { class: "cols c3" },
      stat(`${solved.length} of ${scenarios.length}`, "labs solved"),
      stat(`${earned} of ${available}`, "points earned across all labs"),
      stat(
        attempted.length - solved.length,
        "attempted but not solved yet",
        attempted.length - solved.length > 0 ? "warnc" : "",
      ),
    ),
  );

  page.append(h("div", { class: "cols c2" }, levelCard(scenarios), topicCard(scenarios)));
  page.append(nextUpCard(scenarios));
  page.append(historyCard(attempted));
  if (practice) page.append(practiceCard(practice));
  return page;
}

function levelCard(scenarios) {
  const rows = LEVEL_ORDER.map((level) => {
    const all = scenarios.filter((s) => s.level === level);
    const done = all.filter((s) => s.record.completed).length;
    return {
      label: `${level}: ${done} of ${all.length} solved`,
      value: all.length ? (done / all.length) * 100 : 0,
    };
  });
  return card("By level", barList(rows, { max: 100, unit: "%" }));
}

function topicCard(scenarios) {
  const topics = new Map();
  for (const s of scenarios) {
    for (const topic of s.topics) {
      if (!topics.has(topic)) topics.set(topic, { topic, total: 0, solved: 0, attempted: 0 });
      const t = topics.get(topic);
      t.total += 1;
      if (s.record.completed) t.solved += 1;
      if (s.record.attempts > 0) t.attempted += 1;
    }
  }
  const list = [...topics.values()].sort(
    (a, b) => b.attempted - b.solved - (a.attempted - a.solved) || a.topic.localeCompare(b.topic),
  );
  const revisit = list.filter((t) => t.attempted > t.solved);
  return card(
    "By topic",
    h(
      "div",
      { class: "stack" },
      revisit.length
        ? callout(
            "warn",
            h("b", null, "Worth another go: "),
            revisit
              .slice(0, 4)
              .map((t) => t.topic)
              .join(", "),
          )
        : null,
      barList(
        list.slice(0, 14).map((t) => ({
          label: `${t.topic} (${t.solved}/${t.total})`,
          value: t.total ? (t.solved / t.total) * 100 : 0,
          kind: t.attempted > t.solved ? "warn" : "",
        })),
        { max: 100, unit: "%" },
      ),
    ),
  );
}

function nextUpCard(scenarios) {
  const open = scenarios.filter((s) => !s.record.completed);
  open.sort(
    (a, b) =>
      LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) ||
      (b.record.attempts > 0) - (a.record.attempts > 0),
  );
  if (!open.length)
    return callout(
      "good",
      h("b", null, "Every lab is solved. "),
      "Ask your trainer for new scenarios, or write your own in the authoring screen if you have trainer access.",
    );
  return card(
    "What to try next",
    table(
      [
        { label: "Lab", render: (s) => h("a", { href: `#/labs/${s.id}` }, h("b", null, s.title)) },
        { label: "Level", render: (s) => levelBadge(s.level) },
        { label: "Time", render: (s) => `${s.minutes} min` },
        { label: "Points", key: "points" },
        {
          label: "So far",
          render: (s) =>
            s.record.attempts
              ? badge(
                  `${s.record.attempts} attempt${s.record.attempts === 1 ? "" : "s"}, best ${s.record.best ? `${s.record.best.score}/${s.record.best.max}` : "ungraded"}`,
                  "warn",
                )
              : badge("not started"),
        },
        {
          label: "",
          class: "right",
          sortable: false,
          render: (s) =>
            h(
              "button",
              { class: "btn sm primary", type: "button", onclick: () => startScenario(s.id) },
              s.record.attempts ? "Try again" : "Start",
            ),
        },
      ],
      open.slice(0, 8),
      { dense: true },
    ),
    { flat: true },
  );
}

function historyCard(attempted) {
  if (!attempted.length)
    return card(
      "Attempt history",
      empty("No graded attempts yet", "Start a lab and press Grade my work to record a result."),
    );
  const sorted = [...attempted].sort((a, b) => (b.record.best?.at || 0) - (a.record.best?.at || 0));
  return card(
    "Attempt history",
    table(
      [
        { label: "Lab", render: (s) => h("a", { href: `#/labs/${s.id}` }, s.title) },
        { label: "Attempts", render: (s) => s.record.attempts, sort: (s) => s.record.attempts },
        {
          label: "Best score",
          render: (s) =>
            s.record.best
              ? h(
                  "div",
                  { style: { minWidth: "130px" } },
                  h(
                    "div",
                    { class: `progress ${s.record.completed ? "good" : ""}` },
                    h("i", {
                      style: { width: `${(s.record.best.score / s.record.best.max) * 100}%` },
                    }),
                  ),
                  h(
                    "span",
                    { class: "small muted" },
                    `${s.record.best.score} of ${s.record.best.max}`,
                  ),
                )
              : "",
          sort: (s) => (s.record.best ? s.record.best.score / s.record.best.max : -1),
        },
        {
          label: "Result",
          render: (s) => (s.record.completed ? badge("solved", "up") : badge("not solved", "warn")),
        },
        {
          label: "Last graded",
          render: (s) =>
            s.record.best?.at ? fmt.ago(new Date(s.record.best.at).toISOString()) : "",
          sort: (s) => s.record.best?.at || 0,
        },
        {
          label: "",
          class: "right",
          render: (s) =>
            s.record.best?.project
              ? h(
                  "a",
                  { class: "btn sm", href: `#/project/${s.record.best.project}` },
                  "Open attempt",
                )
              : "",
        },
      ],
      sorted,
      { dense: true },
    ),
    { flat: true },
  );
}

function practiceCard(p) {
  if (!p.sessions)
    return card(
      "Subnetting practice",
      h(
        "p",
        { class: "muted" },
        "No practice sets yet. ",
        h("a", { href: "#/practice" }, "Try one"),
        ".",
      ),
    );
  const recent = p.recent.slice(-12);
  const bars = barList(
    recent.map((r, i) => ({
      label: `Set ${p.sessions - recent.length + i + 1}`,
      value: r.percent,
      kind: r.percent < 50 ? "bad" : r.percent < 80 ? "warn" : "",
    })),
    { max: 100, unit: "%" },
  );
  return card(
    "Subnetting practice",
    h(
      "div",
      { class: "stack" },
      h(
        "div",
        { class: "cols c3" },
        stat(p.sessions, "sets completed"),
        stat(`${Math.round((p.score / Math.max(1, p.max)) * 100)}%`, "fields correct overall"),
        stat(
          `${recent.length ? Math.round(recent.reduce((s, r) => s + r.percent, 0) / recent.length) : 0}%`,
          `average of the last ${recent.length}`,
        ),
      ),
      bars,
      Object.keys(p.byType).length
        ? h(
            "div",
            null,
            h("h4", null, "Strongest and weakest question types"),
            barList(
              Object.entries(p.byType).map(([k, v]) => ({
                label: `${k} (${v.right} of ${v.total})`,
                value: Math.round((v.right / v.total) * 100),
                kind: v.right / v.total < 0.5 ? "bad" : v.right / v.total < 0.8 ? "warn" : "",
              })),
              { max: 100, unit: "%" },
            ),
          )
        : null,
    ),
  );
}
