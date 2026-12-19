import { h } from "../lib/dom.mjs";
import { icon } from "../lib/icons.mjs";
import { api } from "../lib/api.mjs";
import { app } from "../lib/store.mjs";
import { greeting, num, plural, relTime, labName, dateOnly, labColour } from "../lib/format.mjs";
import { heatmap, donut, ring } from "../lib/charts.mjs";
import {
  statCard,
  levelPill,
  streakBadge,
  progressBar,
  emptyState,
  pageSkeleton,
} from "../components/ui.mjs";
import { toast, ok as toastOk, fail as toastFail } from "../lib/toast.mjs";
import { t } from "../lib/i18n.mjs";
import { checklistCard } from "../components/checklist.mjs";
import { localDay } from "../lib/format.mjs";

export const title = "Dashboard";

const REC_ICON = { review: "brain", track: "route", explore: "compass" };

function recommendation(r) {
  const href = r.kind === "review" ? "#/review" : `#/feature/${r.featureId}`;
  return h(
    "a",
    { class: ["rec", r.kind], href, style: { color: "inherit" } },
    h("div", { class: "kind-ico" }, icon(REC_ICON[r.kind] || "zap")),
    h(
      "div",
      { class: "grow" },
      h("div", { style: { fontWeight: 650 } }, r.title),
      h("div", { class: "small mut-2" }, r.reason),
    ),
    icon("chevron-right", { size: 16 }),
  );
}

function weeklyCard(w) {
  const row = (label, have, goal, unit = "") =>
    h(
      "div",
      null,
      h(
        "div",
        { class: "row between small" },
        h("span", null, label),
        h("span", { class: "mut-2" }, `${num(have)}${unit} / ${num(goal)}${unit}`),
      ),
      progressBar(Math.min(100, (have / Math.max(1, goal)) * 100), {
        cls: have >= goal ? "ok" : "",
        label,
      }),
    );
  return h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, t("dash.thisWeek")),
      h("a", { class: "btn sm ghost", href: "#/settings" }, "Edit goals"),
    ),
    h(
      "div",
      { class: "card-body stack" },
      row("Runs", w.runs, w.goals.weeklyRuns),
      row("Different features", w.features, w.goals.weeklyFeatures),
      row("Minutes studied", w.minutes, w.goals.dailyMinutes * 5),
      h(
        "div",
        { class: "small mut" },
        `Today: ${w.todayMinutes} of ${w.goals.dailyMinutes} minutes`,
      ),
    ),
  );
}

const greetingText = () => {
  const hr = new Date().getHours();
  return t(
    hr < 5
      ? "greet.late"
      : hr < 12
        ? "greet.morning"
        : hr < 17
          ? "greet.afternoon"
          : "greet.evening",
  );
};

async function takeRest() {
  try {
    await api.setRest(localDay(), true);
    toastOk(t("dash.restOn"));
  } catch (e) {
    toastFail("Could not set a rest day", e.message);
  }
}

function challengeCard(c) {
  if (!c) return null;
  const kindLabel = { run: "Run", vary: "Vary the inputs", note: "Run and write it up" }[c.kind];
  return h(
    "div",
    {
      class: ["card", c.done && "note-card"],
      style: c.done ? { borderColor: "var(--ok)" } : { borderColor: "var(--accent)" },
    },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, t("dash.challenge")),
      h(
        "span",
        { class: ["badge", c.done ? "ok" : "accent"] },
        c.done ? t("dash.challengeDone") : `+${c.xp} XP`,
      ),
    ),
    h(
      "div",
      { class: "card-body stack-sm" },
      h(
        "div",
        null,
        h("span", { class: "badge brand" }, kindLabel),
        " ",
        h("span", { class: "mono", style: { fontWeight: 650 } }, c.featureId),
      ),
      h("p", { style: { margin: 0 } }, c.goal),
      h(
        "div",
        { class: "small mut-2" },
        `${c.have} of ${c.need} done${c.streak ? ` · ${c.streak} day challenge streak` : ""} · ${c.completedTotal} completed in all`,
      ),
      h(
        "div",
        null,
        h(
          "a",
          { class: ["btn sm", !c.done && "primary"], href: `#/feature/${c.featureId}` },
          icon("play", { size: 13 }),
          t("dash.challengeGo"),
        ),
      ),
    ),
  );
}

export async function render(ctx) {
  const o = await api.overview();
  app.set({ unread: o.unread, dueReviews: o.reviews.due });
  for (const a of o.newAchievements)
    toast({
      title: `Achievement unlocked: ${a.title}`,
      body: a.description,
      kind: "ok",
      timeout: 7000,
    });
  const name = o.profile.displayName || o.user.name.split(" ")[0];
  const empty = o.stats.totalRuns === 0;

  const hero = h(
    "section",
    { class: "hero" },
    h(
      "div",
      { class: "hero-main" },
      h("h1", null, `${greetingText()}, ${name}`),
      h(
        "p",
        { class: "mut-2 mb-3" },
        empty
          ? t("dash.welcomeNew")
          : t("dash.tried", {
              n: o.stats.featuresTried,
              total: o.stats.featuresTotal,
              labs: o.stats.labsTouched,
            }),
      ),
      h(
        "div",
        { class: "row" },
        levelPill(o.level),
        streakBadge(o.stats.streak),
        h(
          "button",
          {
            class: "btn sm ghost",
            title: "A rest day keeps your streak alive without needing a run",
            onClick: () => takeRest(),
          },
          icon("moon", { size: 14 }),
          t("dash.restDay"),
        ),
        h(
          "span",
          { class: "small mut-2" },
          t("dash.xpToLevel", { n: num(o.level.next - o.xp), level: o.level.level + 1 }),
        ),
      ),
    ),
    ring({
      pct: o.level.pct,
      size: 92,
      thickness: 10,
      label: "Level progress",
      sub: `L${o.level.level}`,
    }),
  );

  const stats = h(
    "div",
    { class: "grid cols-4" },
    statCard({
      label: t("dash.totalRuns"),
      value: o.stats.totalRuns,
      sub: `${o.stats.runsThisWeek} this week`,
      iconName: "play",
      href: "#/history",
    }),
    statCard({
      label: t("dash.featuresTried"),
      value: o.stats.featuresTried,
      sub: `of ${o.stats.featuresTotal}`,
      iconName: "flask",
      href: "#/labs",
    }),
    statCard({
      label: t("dash.reviewsDue"),
      value: o.reviews.due,
      sub:
        o.reviews.retention === null
          ? "Run a feature to start"
          : `${o.reviews.retention}% recalled`,
      iconName: "brain",
      href: "#/review",
    }),
    statCard({
      label: t("dash.openTasks"),
      value: o.tasks.open,
      sub: o.tasks.overdue
        ? `${o.tasks.overdue} overdue`
        : o.tasks.next
          ? `Next: ${o.tasks.next.title}`
          : "Nothing assigned",
      iconName: "clipboard",
      href: "#/tasks",
    }),
  );

  const recs = h(
    "div",
    { class: "card" },
    h("div", { class: "card-head" }, h("h2", null, t("dash.suggested"))),
    o.recommended.length
      ? h("div", null, o.recommended.map(recommendation))
      : emptyState({
          iconName: "check-circle",
          title: "You are all caught up",
          body: "Explore a new lab or revisit a track.",
        }),
  );

  const recent = h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, t("dash.recent")),
      h("a", { class: "btn sm ghost", href: "#/history" }, "All history"),
    ),
    o.recent.length
      ? h(
          "ul",
          { class: "list" },
          o.recent.map((r) =>
            h(
              "a",
              { class: "list-item", href: `#/feature/${r.featureId}` },
              h("span", { class: ["badge", r.ok ? "ok" : "bad", "dot"] }, r.ok ? "ok" : "error"),
              h(
                "div",
                { class: "grow" },
                h(
                  "div",
                  { class: "title truncate" },
                  h("span", { class: "mono" }, r.featureId),
                  ` ${r.title}`,
                ),
                h("div", { class: "meta" }, r.ok ? r.summary?.preview || "" : r.error),
              ),
              h("span", { class: "small mut nowrap" }, relTime(r.at)),
            ),
          ),
        )
      : emptyState({
          iconName: "terminal",
          title: "No runs yet",
          body: "Your latest runs appear here so you can pick up where you left off.",
          action: h("a", { class: "btn primary", href: "#/labs" }, "Browse labs"),
        }),
  );

  const labsCard = h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, t("dash.coverage")),
      h("a", { class: "btn sm ghost", href: "#/labs" }, "All labs"),
    ),
    h(
      "div",
      { class: "card-body lab-bars" },
      o.stats.labs
        .slice(0, 10)
        .map((l) =>
          h(
            "div",
            { class: "lab-bar" },
            h("a", { href: `#/labs/${l.lab}`, title: labName(l.lab) }, l.lab.replace(/LAB$/, "")),
            progressBar(l.pct, { label: `${labName(l.lab)} coverage` }),
            h("span", { class: "num" }, `${l.tried}/${l.total}`),
          ),
        ),
    ),
  );

  const tracks = o.tracks.length
    ? h(
        "div",
        { class: "card" },
        h(
          "div",
          { class: "card-head" },
          h("h2", null, t("dash.yourTracks")),
          h("a", { class: "btn sm ghost", href: "#/tracks" }, "All tracks"),
        ),
        h(
          "ul",
          { class: "list" },
          o.tracks.map((t) =>
            h(
              "a",
              { class: "list-item", href: `#/tracks/${t.id}` },
              h(
                "div",
                { class: "grow" },
                h("div", { class: "title" }, t.title),
                progressBar(t.pct, { cls: "thin", label: t.title }),
              ),
              h("span", { class: "small mut nowrap" }, `${t.done}/${t.total}`),
            ),
          ),
        ),
      )
    : null;

  const activity = h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, t("dash.activity")),
      h("span", { class: "small mut" }, `${o.stats.activeDays} active days`),
      h("a", { class: "btn sm ghost", href: "#/insights" }, "Insights"),
    ),
    h("div", { class: "card-body" }, heatmap(o.grid)),
  );

  const favs = o.favourites.length
    ? h(
        "div",
        { class: "card" },
        h("div", { class: "card-head" }, h("h2", null, t("dash.favourites"))),
        h(
          "ul",
          { class: "list" },
          o.favourites
            .slice(0, 6)
            .map((f) =>
              h(
                "a",
                { class: "list-item", href: `#/feature/${f.id}` },
                icon("star", { size: 16 }),
                h(
                  "div",
                  { class: "grow truncate" },
                  h("span", { class: "mono" }, f.id),
                  ` ${f.title}`,
                ),
              ),
            ),
        ),
      )
    : null;

  const ach = h(
    "div",
    { class: "card" },
    h(
      "div",
      { class: "card-head" },
      h("h2", null, t("dash.achievements")),
      h("span", { class: "small mut" }, `${o.achievements.unlocked}/${o.achievements.total}`),
      h("a", { class: "btn sm ghost", href: "#/achievements" }, "View all"),
    ),
    o.achievements.recent.length
      ? h(
          "ul",
          { class: "list" },
          o.achievements.recent.map((a) =>
            h(
              "li",
              { class: "list-item" },
              icon("award", { size: 18 }),
              h(
                "div",
                { class: "grow" },
                h("div", { class: "title" }, a.title),
                h("div", { class: "meta" }, a.description),
              ),
            ),
          ),
        )
      : h(
          "div",
          { class: "card-body mut" },
          "Run your first feature to earn your first achievement.",
        ),
  );

  return h(
    "div",
    { class: "page" },
    hero,
    h("div", { class: "mt-4" }, stats),
    h(
      "div",
      { class: "grid cols-main-side mt-4" },
      h(
        "div",
        { class: "stack" },
        challengeCard(o.challenge),
        checklistCard(o),
        recs,
        recent,
        activity,
        labsCard,
      ),
      h("div", { class: "stack" }, weeklyCard(o.weekly), tracks, favs, ach),
    ),
  );
}
