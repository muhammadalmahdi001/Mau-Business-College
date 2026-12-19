// A printable practice summary generated from the learner's own lab records. It is NOT an official
// transcript and says so on the page; its purpose is to help a learner show a trainer or supervisor
// what they have practised.
import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { download } from "../lib/util.mjs";
import { dateOnly, labName, localDay, num } from "../lib/format.mjs";
import { skillRows, band } from "../lib/skills.mjs";
import { pageHead } from "../components/ui.mjs";

export const title = "Practice summary";

export async function render() {
  const [o, q, tracks, tasks, pf, ach] = await Promise.all([
    api.overview(),
    api.quizzes(),
    api.tracks(),
    api.tasks(),
    api.portfolio(),
    api.achievements(),
  ]);
  const name = o.profile.displayName || o.user.name;
  const today = localDay();
  const skills = skillRows(o.stats.labs, q.quizzes).filter((r) => r.runs > 0);
  const doneTracks = tracks.tracks.filter((t) => t.complete);
  const partTracks = tracks.tracks.filter((t) => t.done > 0 && !t.complete);
  const passed = q.quizzes.filter((x) => x.kind === "track" && x.passed);
  const accepted = tasks.tasks.filter((t) => t.state.status === "accepted");
  const unlocked = ach.achievements.filter((a) => a.unlocked);

  const data = {
    generatedOn: today,
    learner: { id: o.user.id, name },
    totals: {
      runs: o.stats.totalRuns,
      featuresTried: o.stats.featuresTried,
      featuresAvailable: o.stats.featuresTotal,
      activeDays: o.stats.activeDays,
      longestStreak: o.stats.streak.longest,
      level: o.level.level,
      xp: o.xp,
    },
    labs: skills.map((s) => ({
      lab: s.lab,
      name: labName(s.lab),
      tried: s.tried,
      total: s.total,
      runs: s.runs,
      score: s.score,
    })),
    tracksCompleted: doneTracks.map((t) => t.title),
    tracksInProgress: partTracks.map((t) => ({ title: t.title, done: t.done, of: t.total })),
    quizzesPassed: passed.map((x) => ({ title: x.title, best: x.best })),
    tasksAccepted: accepted.map((t) => ({
      title: t.title,
      score: t.state.score,
      outOf: t.points,
      onTime: !!t.state.onTime,
    })),
    portfolio: pf.totals,
    achievements: unlocked.map((a) => a.title),
  };

  const section = (t, ...kids) => h("section", { class: "tr-section" }, h("h2", null, t), ...kids);
  const none = (t) => h("p", { class: "mut" }, t);
  const doc = h(
    "article",
    { class: "card transcript" },
    h(
      "div",
      { class: "card-body" },
      h(
        "header",
        { class: "tr-head" },
        h(
          "div",
          null,
          h("h1", null, "Practice summary"),
          h("div", { class: "mut-2" }, "MAU Virtual Technology Lab"),
        ),
        h(
          "div",
          { class: "right" },
          h("div", { style: { fontWeight: 700 } }, name),
          h("div", { class: "small mut" }, `${o.user.id} · generated ${dateOnly(today)}`),
        ),
      ),
      h(
        "div",
        { class: "callout warn" },
        h("strong", null, "Not an official transcript"),
        "This summary is produced from the learner’s own practice records in the virtual lab. Competence is assessed by the college and its assessors, not by this document.",
      ),
      section(
        "At a glance",
        h(
          "div",
          { class: "kv-grid" },
          [
            ["Runs", num(data.totals.runs)],
            ["Features tried", `${data.totals.featuresTried} of ${data.totals.featuresAvailable}`],
            ["Active days", data.totals.activeDays],
            ["Longest streak", `${data.totals.longestStreak} days`],
            ["Level", `${data.totals.level} (${num(data.totals.xp)} XP)`],
            ["Portfolio versions", pf.totals.versions],
          ].map(([k, v]) =>
            h("div", { class: "kv" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v)),
          ),
        ),
      ),
      section(
        "Practice by lab",
        skills.length
          ? h(
              "table",
              null,
              h(
                "thead",
                null,
                h(
                  "tr",
                  null,
                  ["Lab", "Features tried", "Runs", "Score", "Band"].map((x, i) =>
                    h("th", { class: i && i < 4 ? "num" : "" }, x),
                  ),
                ),
              ),
              h(
                "tbody",
                null,
                skills.map((s) =>
                  h(
                    "tr",
                    null,
                    h("td", null, labName(s.lab)),
                    h("td", { class: "num" }, `${s.tried}/${s.total}`),
                    h("td", { class: "num" }, num(s.runs)),
                    h("td", { class: "num" }, s.score),
                    h("td", null, band(s.score)),
                  ),
                ),
              ),
            )
          : none("No practice recorded yet."),
      ),
      section(
        "Learning tracks",
        doneTracks.length
          ? h(
              "ul",
              null,
              doneTracks.map((t) => h("li", null, `${t.title} (completed)`)),
            )
          : null,
        partTracks.length
          ? h(
              "ul",
              null,
              partTracks.map((t) => h("li", null, `${t.title}: ${t.done} of ${t.total} steps`)),
            )
          : null,
        !doneTracks.length && !partTracks.length ? none("No tracks started yet.") : null,
      ),
      section(
        "Quizzes passed",
        passed.length
          ? h(
              "ul",
              null,
              passed.map((x) => h("li", null, `${x.title}: best ${x.best}%`)),
            )
          : none("None yet."),
      ),
      section(
        "Trainer-accepted tasks",
        accepted.length
          ? h(
              "ul",
              null,
              accepted.map((t) =>
                h(
                  "li",
                  null,
                  `${t.title}: ${t.state.score}/${t.points}${t.state.onTime ? " (on time)" : ""}`,
                ),
              ),
            )
          : none("None yet."),
      ),
      section(
        "Portfolio",
        h(
          "p",
          null,
          `${pf.totals.submissions} submission${pf.totals.submissions === 1 ? "" : "s"} (${pf.totals.versions} versions) and ${pf.totals.evidence} registered evidence file${pf.totals.evidence === 1 ? "" : "s"}. Each carries a SHA-256 fingerprint in the portfolio.`,
        ),
      ),
      section(
        "Achievements",
        unlocked.length
          ? h(
              "div",
              { class: "chips" },
              unlocked.map((a) => h("span", { class: "badge accent" }, a.title)),
            )
          : none("None yet."),
      ),
    ),
  );

  return h(
    "div",
    { class: "page narrow" },
    pageHead({
      title: "Practice summary",
      sub: "A printable summary of what you have practised.",
      actions: [
        h(
          "button",
          {
            class: "btn",
            onClick: () =>
              download(
                `practice-summary-${today}.json`,
                JSON.stringify(data, null, 2),
                "application/json",
              ),
          },
          icon("download", { size: 14 }),
          "JSON",
        ),
        h(
          "button",
          { class: "btn primary", onClick: () => window.print() },
          icon("printer", { size: 14 }),
          "Print or save as PDF",
        ),
      ],
    }),
    doc,
  );
}
