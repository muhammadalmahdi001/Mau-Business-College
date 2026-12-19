// HTTP routes for the learner interface, mounted by core/app.mjs under /api/v1/learner/*.
// Every handler receives `rc` = { user, store, registry, ctx, query, body, now } and returns JSON-able data.
// Throwing VErr / forbid() gives the usual 4xx responses.
import { VErr, forbid } from "../util.mjs";
import { ACHIEVEMENTS, bonusXp, evaluate as evaluateAchievements } from "./achievements.mjs";
import { TRACKS, trackById, trackProgress } from "./curriculum.mjs";
import * as N from "./notifications.mjs";
import * as P from "./personal.mjs";
import { activityEvents, activityGrid, computeStats, levelFromXp } from "./progress.mjs";
import * as R from "./reviews.mjs";
import * as Z from "./quizzes.mjs";
import * as Ch from "./challenge.mjs";
import { PRIMERS } from "./primers.mjs";
import { TRY_THIS } from "./trythis.mjs";
import * as H from "./help.mjs";
import { allRuns, clearRuns, getRun, readRuns } from "./runlog.mjs";
import * as T from "./tasks.mjs";
import { addDays, dayKey, intParam, matches, needFeature, paginate, weekStart } from "./util.mjs";

const scopeOf = (rc) => rc.store.scope(`learner:${rc.user.id}`);
const labsOf = (registry) =>
  [
    ...new Set([...registry.values()].filter((s) => s.actor === "student").map((s) => s.lab)),
  ].sort();

function attemptsOf(rc) {
  const m = new Map();
  for (const k of rc.ctx.ws.keys("attempt:")) {
    const id = k.slice(8);
    const a = rc.ctx.ws.get(k);
    if (a && rc.registry.has(id)) m.set(id, { ...a, lab: rc.registry.get(id).lab });
  }
  return m;
}

/** Everything derived from stored evidence, computed once per request. */
function derive(rc) {
  const S = scopeOf(rc);
  const profile = P.getProfile(S);
  const tz = rc.query.tz !== undefined ? Number(rc.query.tz) || 0 : profile.tzOffsetMin;
  const runs = allRuns(rc.store, rc.user.id);
  const attempts = attemptsOf(rc);
  const tasksDone = T.acceptedCounts(rc.store, rc.user.id);
  const reviews = R.readStore(S);
  // track completion needs run counts first, so compute a light pass
  const light = computeStats({
    runs,
    attempts,
    registry: rc.registry,
    tzOffsetMin: tz,
    now: rc.now,
  });
  const tracks = TRACKS.map((t) => trackProgress(t, light.okRuns));
  const tracksComplete = tracks.filter((t) => t.complete).length;
  const todayKey = dayKey(rc.now.toISOString(), tz);
  const challengeIds = Ch.eligible(rc.registry);
  const challengeDone = Ch.completedDays(runs, P.listNotes(S), challengeIds, tz);
  const cStreak = Ch.challengeStreak(challengeDone, todayKey);
  const stats = computeStats({
    runs,
    attempts,
    registry: rc.registry,
    tzOffsetMin: tz,
    now: rc.now,
    extra: {
      rest: profile.restDays,
      challengeDays: challengeDone.size,
      challengeStreak: cStreak.current,
      quizzesPassed: Z.counts(S).passed,
      quizzesPerfect: Z.counts(S).perfect,
      tasksAccepted: tasksDone.accepted,
      tasksOnTime: tasksDone.onTime,
      tracksComplete,
      reviews: reviews.log,
      notes: P.noteCount(S),
      favourites: P.getFavourites(S).length,
    },
  });
  return {
    S,
    profile,
    tz,
    runs,
    attempts,
    tracks,
    stats,
    reviews,
    tasksDone,
    challengeIds,
    challengeDone,
    cStreak,
  };
}

function syncAchievements(rc, d) {
  const list = evaluateAchievements(d.stats);
  const rec = d.S.get("ach") || {};
  const fresh = [];
  for (const a of list) {
    if (a.unlocked && !rec[a.id]) {
      rec[a.id] = rc.now.toISOString();
      fresh.push(a);
      N.push(rc.store, rc.user.id, {
        key: `ach:${a.id}`,
        type: "achievement",
        title: `Achievement unlocked: ${a.title}`,
        body: a.description,
        link: "#/achievements",
      });
    }
  }
  if (fresh.length) d.S.put("ach", rec);
  const unlockedIds = list.filter((a) => a.unlocked).map((a) => a.id);
  const total = d.stats.baseXp + bonusXp(unlockedIds);
  return {
    list: list.map((a) => ({ ...a, unlockedAt: rec[a.id] || null })),
    fresh,
    xp: total,
    level: levelFromXp(total),
  };
}

/** Notices that depend on the clock: tasks due within 48 h. Keyed by day so each fires once. */
function raiseDueNotices(rc) {
  for (const t of T.listForLearner(rc.store, rc.user, rc.now)) {
    if (["submitted", "accepted"].includes(t.state.status)) continue;
    if (t.dueInHours !== null && t.dueInHours >= 0 && t.dueInHours <= 48) {
      N.push(rc.store, rc.user.id, {
        key: `due:${t.id}:${rc.now.toISOString().slice(0, 10)}`,
        type: "deadline",
        title: `Due soon: ${t.title}`,
        body: `About ${t.dueInHours} hour(s) left`,
        link: `#/tasks/${t.id}`,
      });
    }
    // an "all learners" task the learner has never seen gets one announcement
    N.push(rc.store, rc.user.id, {
      key: `task:${t.id}`,
      type: "task",
      title: `New task: ${t.title}`,
      body: t.due ? `Due ${t.due.slice(0, 10)}` : "",
      link: `#/tasks/${t.id}`,
    });
  }
}

/** One summary of last week, raised once per week on the first overview of the new week. */
function raiseWeeklyDigest(rc, d) {
  const thisWeek = weekStart(d.stats.today);
  const lastWeek = addDays(thisWeek, -7);
  const ev = activityEvents(d.runs, d.attempts).filter(
    (e) => weekStart(dayKey(e.at, d.tz)) === lastWeek,
  );
  if (!ev.length) return null;
  const days = new Set(ev.map((e) => dayKey(e.at, d.tz))).size;
  const features = new Set(ev.map((e) => e.featureId)).size;
  return N.push(rc.store, rc.user.id, {
    key: `digest:${thisWeek}`,
    type: "digest",
    title: "Your week in the lab",
    body: `Last week: ${ev.length} run${ev.length === 1 ? "" : "s"} across ${features} feature${features === 1 ? "" : "s"} on ${days} day${days === 1 ? "" : "s"}.`,
    link: "#/insights",
  });
}

const plainStats = (s) => {
  const { perFeature, okRuns, ...rest } = s;
  return rest;
};

function challengeView(rc, d) {
  const def = Ch.challengeFor(d.stats.today, d.challengeIds);
  if (!def) return null;
  const svc = rc.registry.get(def.featureId);
  const runsToday = d.runs.filter((r) => r.ok && dayKey(r.at, d.tz) === d.stats.today);
  const notesToday = P.listNotes(d.S, { featureId: def.featureId }).filter(
    (n) => dayKey(n.createdAt, d.tz) === d.stats.today,
  );
  const ev = Ch.evaluate(def, runsToday, notesToday);
  return {
    ...def,
    title: svc.title,
    lab: svc.lab,
    goal: Ch.GOAL_TEXT[def.kind](svc.title),
    ...ev,
    xp: Ch.CHALLENGE_XP,
    streak: d.cStreak.current,
    longest: d.cStreak.longest,
    completedTotal: d.challengeDone.size,
  };
}

function recommendations(rc, d, dueCards) {
  const out = [];
  if (dueCards.length)
    out.push({
      kind: "review",
      featureId: dueCards[0].featureId,
      title: `Review ${dueCards[0].featureId}`,
      reason: `${dueCards.length} feature${dueCards.length === 1 ? "" : "s"} due for spaced review`,
    });
  const enrolled = d.profile.enrolled
    .map((id) => d.tracks.find((t) => t.id === id))
    .filter(Boolean);
  const candidates = (enrolled.length ? enrolled : d.tracks).filter((t) => !t.complete && t.next);
  const best = candidates.slice().sort((a, b) => b.pct - a.pct || a.total - b.total)[0];
  if (best)
    out.push({
      kind: "track",
      trackId: best.id,
      featureId: best.next,
      title: `${best.title}: ${best.next}`,
      reason: best.done
        ? `${best.done} of ${best.total} steps done in this track`
        : "A good place to start",
    });
  const touched = new Set(d.stats.perFeature.keys());
  const quiet = d.stats.labs.filter((l) => l.tried === 0).map((l) => l.lab);
  if (quiet.length && d.stats.featuresTried >= 5) {
    const lab = quiet[0];
    const first = [...rc.registry.values()]
      .filter((s) => s.lab === lab && s.actor === "student")
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (first)
      out.push({
        kind: "explore",
        featureId: first.id,
        title: `Explore ${lab}: ${first.title}`,
        reason: `You have not tried ${lab} yet`,
      });
  } else {
    const fresh = [...rc.registry.values()]
      .filter((s) => s.actor === "student" && !touched.has(s.id) && !s.stateful)
      .sort((a, b) => a.id.localeCompare(b.id))[0];
    if (fresh)
      out.push({
        kind: "explore",
        featureId: fresh.id,
        title: fresh.title,
        reason: "Something you have not tried",
      });
  }
  return out.slice(0, 4);
}

function weeklyProgress(rc, d) {
  const goals = P.getGoals(d.S);
  const thisWeek = weekStart(d.stats.today);
  const ev = activityEvents(d.runs, d.attempts).filter(
    (e) => weekStart(dayKey(e.at, d.tz)) === thisWeek,
  );
  const features = new Set(ev.map((e) => e.featureId));
  const time = P.getStudyTime(d.S);
  let minutes = 0;
  let todayMinutes = 0;
  for (let i = 0; i < 7; i++) {
    const day = addDays(thisWeek, i);
    minutes += Math.round((time[day]?.total || 0) / 60);
  }
  todayMinutes = Math.round((time[d.stats.today]?.total || 0) / 60);
  return {
    goals,
    runs: ev.length,
    features: features.size,
    minutes,
    todayMinutes,
    weekStart: thisWeek,
  };
}

// ---------------------------------------------------------------------------------------------
const routes = [];
const on = (method, pattern, fn) =>
  routes.push({ method, re: new RegExp(`^${pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`), fn });
const staffOnly = (rc) => forbid(["trainer", "admin"].includes(rc.user.role), "Trainer/admin only");

on("GET", "/overview", (rc) => {
  const d = derive(rc);
  raiseDueNotices(rc);
  raiseWeeklyDigest(rc, d);
  const ach = syncAchievements(rc, d);
  const due = R.dueCards(d.reviews.cards, d.stats.today);
  const tasks = T.listForLearner(rc.store, rc.user, rc.now);
  const open = tasks.filter((t) => !["accepted"].includes(t.state.status));
  const favs = P.getFavourites(d.S)
    .map((id) => rc.registry.get(id))
    .filter(Boolean)
    .map((s) => ({ id: s.id, lab: s.lab, title: s.title }));
  const events = activityEvents(d.runs, d.attempts);
  return {
    user: rc.user,
    profile: d.profile,
    stats: plainStats(d.stats),
    xp: ach.xp,
    level: ach.level,
    weekly: weeklyProgress(rc, d),
    grid: activityGrid(events, d.tz, d.stats.today, 140),
    recent: readRuns(rc.store, rc.user.id, { limit: 8 }).map((r) => ({
      ...r,
      title: rc.registry.get(r.featureId)?.title || r.featureId,
    })),
    favourites: favs,
    tasks: {
      total: tasks.length,
      open: open.length,
      overdue: open.filter((t) => t.overdue).length,
      next: open[0]
        ? { id: open[0].id, title: open[0].title, due: open[0].due, status: open[0].state.status }
        : null,
    },
    reviews: {
      due: due.length,
      total: d.reviews.cards.length,
      retention: R.retention(d.reviews.cards),
    },
    unread: N.unreadCount(rc.store, rc.user.id),
    challenge: challengeView(rc, d),
    recommended: recommendations(rc, d, due),
    newAchievements: ach.fresh,
    achievements: {
      unlocked: ach.list.filter((a) => a.unlocked).length,
      total: ACHIEVEMENTS.length,
      recent: ach.list
        .filter((a) => a.unlocked)
        .sort((a, b) => String(b.unlockedAt).localeCompare(String(a.unlockedAt)))
        .slice(0, 4),
    },
    tracks: d.tracks
      .filter((t) => d.profile.enrolled.includes(t.id) || (t.done > 0 && !t.complete))
      .map(({ steps, ...t }) => t),
  };
});

on("GET", "/catalogue", (rc) => {
  const S = scopeOf(rc);
  const favs = new Set(P.getFavourites(S));
  const attempts = attemptsOf(rc);
  const logged = new Map();
  for (const r of allRuns(rc.store, rc.user.id)) {
    const e = logged.get(r.featureId) || { count: 0, last: null };
    e.count++;
    if (!e.last || r.at > e.last) e.last = r.at;
    logged.set(r.featureId, e);
  }
  const cards = new Map(R.readStore(S).cards.map((c) => [c.featureId, c]));
  const q = rc.query.q || "";
  const lab = rc.query.lab && rc.query.lab !== "ALL" ? rc.query.lab : null;
  const items = [...rc.registry.values()]
    .filter((s) => s.actor === "student" || rc.user.role !== "student")
    .filter((s) => !lab || s.lab === lab)
    .filter((s) => matches(q, s.id, s.title, s.summary))
    .map((s) => {
      const a = attempts.get(s.id);
      const l = logged.get(s.id);
      const count = Math.max(a?.count || 0, l?.count || 0);
      return {
        id: s.id,
        lab: s.lab,
        title: s.title,
        summary: s.summary,
        stateful: s.stateful,
        auto: !!s.auto,
        partial: s.partial,
        untested: !!s.untested,
        fieldCount: s.fields.length,
        runs: count,
        lastAt: l?.last || a?.last?.at || null,
        favourite: favs.has(s.id),
        dueReview:
          cards.has(s.id) &&
          cards.get(s.id).due <= dayKey(rc.now.toISOString(), P.getProfile(S).tzOffsetMin),
      };
    });
  const filter = rc.query.filter;
  const filtered = items.filter((i) =>
    filter === "tried"
      ? i.runs > 0
      : filter === "new"
        ? i.runs === 0
        : filter === "favourites"
          ? i.favourite
          : filter === "due"
            ? i.dueReview
            : true,
  );
  const sortKey = rc.query.sort || "id";
  const sorters = {
    id: (a, b) => a.id.localeCompare(b.id),
    title: (a, b) => a.title.localeCompare(b.title),
    runs: (a, b) => b.runs - a.runs || a.id.localeCompare(b.id),
    recent: (a, b) =>
      String(b.lastAt || "").localeCompare(String(a.lastAt || "")) || a.id.localeCompare(b.id),
  };
  filtered.sort(sorters[sortKey] || sorters.id);
  const labs = labsOf(rc.registry).map((name) => ({
    lab: name,
    total: items.filter((i) => i.lab === name).length,
  }));
  return {
    ...paginate(filtered, {
      limit: intParam(rc.query.limit, 60, 1, 500),
      offset: intParam(rc.query.offset, 0, 0, 100000),
    }),
    labs,
  };
});

on("GET", "/feature/:id", (rc) => {
  const s = needFeature(rc.registry, rc.params.id);
  forbid(s.actor === "student" || rc.user.role !== "student", "Not available to learners");
  const S = scopeOf(rc);
  const att = rc.ctx.ws.get(`attempt:${s.id}`);
  const card = R.readStore(S).cards.find((c) => c.featureId === s.id) || null;
  const inTracks = TRACKS.filter((t) => t.steps.some((x) => x.featureId === s.id)).map((t) => ({
    id: t.id,
    title: t.title,
    step: t.steps.findIndex((x) => x.featureId === s.id) + 1,
    of: t.steps.length,
  }));
  const siblings = [...rc.registry.values()]
    .filter((x) => x.lab === s.lab && x.actor === "student")
    .sort((a, b) => a.id.localeCompare(b.id));
  const idx = siblings.findIndex((x) => x.id === s.id);
  return {
    id: s.id,
    lab: s.lab,
    title: s.title,
    summary: s.summary,
    actor: s.actor,
    stateful: s.stateful,
    auto: s.auto,
    partial: s.partial,
    untested: s.untested,
    fields: s.fields,
    attempts: att ? { count: att.count, lastAt: att.last?.at, lastInput: att.last?.input } : null,
    favourite: P.getFavourites(S).includes(s.id),
    presets: P.listPresets(S, s.id),
    notes: P.listNotes(S, { featureId: s.id }).slice(0, 5),
    review: card,
    runs: readRuns(rc.store, rc.user.id, { featureId: s.id, limit: 12 }),
    tracks: inTracks,
    prev: idx > 0 ? { id: siblings[idx - 1].id, title: siblings[idx - 1].title } : null,
    next:
      idx >= 0 && idx < siblings.length - 1
        ? { id: siblings[idx + 1].id, title: siblings[idx + 1].title }
        : null,
  };
});

on("POST", "/favourite", (rc) => {
  needFeature(rc.registry, rc.body.featureId);
  return { favourites: P.setFavourite(scopeOf(rc), rc.body.featureId, !!rc.body.on) };
});

on("GET", "/presets/:id", (rc) => ({
  presets: P.listPresets(scopeOf(rc), needFeature(rc.registry, rc.params.id).id),
}));
on("POST", "/presets/:id", (rc) =>
  P.savePreset(scopeOf(rc), needFeature(rc.registry, rc.params.id).id, rc.body.name, rc.body.input),
);
on("DELETE", "/presets/:id/:presetId", (rc) => ({
  removed: P.deletePreset(
    scopeOf(rc),
    needFeature(rc.registry, rc.params.id).id,
    rc.params.presetId,
  ),
}));

on("GET", "/notes", (rc) => ({
  notes: P.listNotes(scopeOf(rc), {
    featureId: rc.query.feature,
    tag: rc.query.tag,
    q: rc.query.q,
  }),
  tags: P.noteTags(scopeOf(rc)),
}));
on("POST", "/notes", (rc) => {
  if (rc.body.featureId) needFeature(rc.registry, rc.body.featureId);
  return P.createNote(scopeOf(rc), rc.body);
});
on("PUT", "/notes/:id", (rc) => P.updateNote(scopeOf(rc), rc.params.id, rc.body));
on("DELETE", "/notes/:id", (rc) => {
  P.deleteNote(scopeOf(rc), rc.params.id);
  return { ok: true };
});

on("GET", "/history", (rc) => {
  const limit = intParam(rc.query.limit, 40, 1, 200);
  const items = readRuns(rc.store, rc.user.id, {
    limit,
    before: rc.query.before || null,
    featureId: rc.query.feature || null,
    okOnly: rc.query.ok === "1",
  });
  const all = allRuns(rc.store, rc.user.id);
  return {
    items: items.map((r) => ({ ...r, title: rc.registry.get(r.featureId)?.title || r.featureId })),
    total: all.length,
    nextBefore: items.length === limit ? items[items.length - 1].at : null,
  };
});
on("GET", "/history/:runId", (rc) => {
  const r = getRun(rc.store, rc.user.id, rc.params.runId);
  if (!r) throw new VErr("Run not found (the log keeps the latest 600 runs)", undefined, 404);
  return { ...r, title: rc.registry.get(r.featureId)?.title || r.featureId };
});
on("DELETE", "/history", (rc) => {
  if (rc.query.confirm !== "yes") throw new VErr("Add ?confirm=yes to clear your run history");
  clearRuns(rc.store, rc.user.id);
  rc.store.audit(rc.user.id, "learner.history.clear", "runlog", {});
  return { ok: true };
});

on("GET", "/activity", (rc) => {
  const d = derive(rc);
  const days = intParam(rc.query.days, 140, 7, 400);
  const events = activityEvents(d.runs, d.attempts);
  const byLab = {};
  for (const e of events) {
    const lab = e.lab || rc.registry.get(e.featureId)?.lab || "OTHER";
    byLab[lab] = (byLab[lab] || 0) + 1;
  }
  const time = P.getStudyTime(d.S);
  const timeDays = [];
  for (let i = 13; i >= 0; i--) {
    const day = addDays(d.stats.today, -i);
    timeDays.push({ day, minutes: Math.round((time[day]?.total || 0) / 60) });
  }
  const weeks = {};
  for (const e of events) {
    const w = weekStart(dayKey(e.at, d.tz));
    weeks[w] = (weeks[w] || 0) + 1;
  }
  const weekly = Object.keys(weeks)
    .sort()
    .slice(-12)
    .map((w) => ({ week: w, runs: weeks[w] }));
  return {
    grid: activityGrid(events, d.tz, d.stats.today, days),
    byLab: Object.entries(byLab)
      .map(([lab, runs]) => ({ lab, runs }))
      .sort((a, b) => b.runs - a.runs),
    hours: d.stats.hours,
    timeDays,
    weekly,
    streak: d.stats.streak,
    activeDays: d.stats.activeDays,
  };
});

on("GET", "/tracks", (rc) => {
  const d = derive(rc);
  return {
    tracks: d.tracks.map(({ steps, ...t }) => ({
      ...t,
      enrolled: d.profile.enrolled.includes(t.id),
    })),
    disclaimer:
      "MAU study paths over the features in this build. They are not the official CDACC unit mapping.",
  };
});
on("GET", "/tracks/:id", (rc) => {
  if (!trackById(rc.params.id)) throw new VErr("Track not found", undefined, 404);
  const d = derive(rc);
  const t = d.tracks.find((x) => x.id === rc.params.id);
  return {
    ...t,
    primer: PRIMERS[t.id] || null,
    enrolled: d.profile.enrolled.includes(t.id),
    steps: t.steps.map((s) => ({
      ...s,
      tryThis: TRY_THIS[s.featureId] || null,
      title: rc.registry.get(s.featureId)?.title || s.featureId,
      lab: rc.registry.get(s.featureId)?.lab,
    })),
  };
});
on("POST", "/tracks/:id/enrol", (rc) => {
  if (!trackById(rc.params.id)) throw new VErr("Track not found", undefined, 404);
  const S = scopeOf(rc);
  const p = P.getProfile(S);
  const set = new Set(p.enrolled);
  if (rc.body.on === false) set.delete(rc.params.id);
  else set.add(rc.params.id);
  if (set.size > 8) throw new VErr("You can follow at most 8 tracks at once");
  S.put("profile", { ...p, enrolled: [...set] });
  return { enrolled: [...set] };
});

on("GET", "/tasks", (rc) => {
  raiseDueNotices(rc);
  return { tasks: T.listForLearner(rc.store, rc.user, rc.now) };
});
on("GET", "/tasks/:id", (rc) => {
  const t = T.getTask(rc.store, rc.params.id);
  forbid(T.isAssigned(t, rc.user.id), "This task is not assigned to you");
  return T.view(rc.store, rc.user.id, t, rc.now);
});
on("POST", "/tasks/:id/start", (rc) => T.start(rc.store, rc.user, rc.params.id, rc.now));
on("POST", "/tasks/:id/submit", (rc) =>
  T.submit(rc.store, rc.user, rc.params.id, rc.body.reflection, rc.now),
);

on("POST", "/trainer/tasks", (rc) => T.createTask(rc.store, rc.registry, rc.user, rc.body));
on("GET", "/trainer/tasks", (rc) => {
  staffOnly(rc);
  return { tasks: T.allTasks(rc.store) };
});
on("GET", "/trainer/tasks/:id/submissions", (rc) =>
  T.submissionsFor(rc.store, rc.user, rc.params.id),
);
on("POST", "/trainer/tasks/:id/review", (rc) =>
  T.review(rc.store, rc.user, rc.params.id, String(rc.body.learnerId || ""), rc.body, rc.now),
);
on("POST", "/trainer/tasks/:id/close", (rc) => T.closeTask(rc.store, rc.user, rc.params.id));

on("GET", "/reviews", (rc) => {
  const d = derive(rc);
  const cards = d.reviews.cards;
  const due = R.dueCards(cards, d.stats.today);
  const upcoming = {};
  for (const c of cards) if (c.due > d.stats.today) upcoming[c.due] = (upcoming[c.due] || 0) + 1;
  const title = (id) => rc.registry.get(id)?.title || id;
  return {
    today: d.stats.today,
    due: due.map((c) => ({ ...c, title: title(c.featureId) })),
    total: cards.length,
    retention: R.retention(cards),
    upcoming: Object.entries(upcoming)
      .sort()
      .slice(0, 14)
      .map(([day, n]) => ({ day, n })),
    doneToday: d.reviews.log.filter((l) => dayKey(l.at, d.tz) === d.stats.today).length,
  };
});
on("POST", "/reviews/rate", (rc) => {
  const d = derive(rc);
  return R.rate(d.S, String(rc.body.featureId), Number(rc.body.quality), rc.now, d.tz);
});

on("GET", "/quizzes", (rc) => {
  const S = scopeOf(rc);
  return { quizzes: Z.summary(S), counts: Z.counts(S), passPct: 70 };
});
on("POST", "/quizzes/:id/start", (rc) =>
  Z.start(scopeOf(rc), rc.user.id, decodeURIComponent(rc.params.id), rc.now),
);
on("POST", "/quizzes/attempts/:aid/submit", (rc) =>
  Z.submit(rc.store, scopeOf(rc), rc.user.id, rc.params.aid, rc.body.answers, rc.now),
);
on("GET", "/quizzes/:id/results", (rc) => ({
  results: Z.history(scopeOf(rc), rc.params.id === "all" ? null : decodeURIComponent(rc.params.id)),
}));

on("GET", "/challenge", (rc) => {
  const d = derive(rc);
  const recent = [];
  for (let i = 0; i < 14; i++) {
    const day = addDays(d.stats.today, -i);
    const def = Ch.challengeFor(day, d.challengeIds);
    recent.push({ day, featureId: def.featureId, kind: def.kind, done: d.challengeDone.has(day) });
  }
  return { today: challengeView(rc, d), recent, restDays: d.profile.restDays };
});

on("POST", "/rest", (rc) => {
  const d = derive(rc);
  return { restDays: P.setRestDay(d.S, String(rc.body.day), rc.body.on !== false, d.stats.today) };
});

on("POST", "/help", (rc) => H.create(rc.store, rc.registry, rc.user, rc.body, rc.now));
on("GET", "/help", (rc) => ({ requests: H.listMine(rc.store, rc.user) }));
on("GET", "/help/:id", (rc) => H.view(rc.store, rc.user, rc.params.id));
on("POST", "/help/:id/reply", (rc) =>
  H.learnerReply(rc.store, rc.user, rc.params.id, rc.body.text, rc.now),
);
on("POST", "/help/:id/close", (rc) => H.close(rc.store, rc.user, rc.params.id, rc.now));
on("GET", "/trainer/help", (rc) => ({
  requests: H.queue(rc.store, rc.user, rc.query.status || "open"),
}));
on("POST", "/trainer/help/:id/reply", (rc) =>
  H.trainerReply(rc.store, rc.user, rc.params.id, rc.body.text, rc.now),
);

on("GET", "/trainer/runs/:learnerId/:runId", (rc) => {
  staffOnly(rc);
  const r = getRun(rc.store, rc.params.learnerId, rc.params.runId);
  if (!r) throw new VErr("That run is no longer in the learner's history", undefined, 404);
  rc.store.audit(rc.user.id, "learner.run.view", rc.params.runId, {
    learnerId: rc.params.learnerId,
  });
  return { ...r, title: rc.registry.get(r.featureId)?.title || r.featureId };
});

on("GET", "/collections", (rc) => {
  const cols = P.getCollections(scopeOf(rc));
  return {
    collections: cols.map((c) => ({
      ...c,
      features: c.featureIds
        .map((id) => rc.registry.get(id))
        .filter(Boolean)
        .map((s) => ({ id: s.id, lab: s.lab, title: s.title })),
    })),
  };
});
on("POST", "/collections", (rc) => P.createCollection(scopeOf(rc), rc.body.name, rc.registry));
on("PUT", "/collections/:id", (rc) =>
  P.updateCollection(scopeOf(rc), rc.params.id, rc.body, rc.registry),
);
on("DELETE", "/collections/:id", (rc) => {
  P.deleteCollection(scopeOf(rc), rc.params.id);
  return { ok: true };
});

on("GET", "/snapshots", (rc) => ({ snapshots: P.listSnapshots(scopeOf(rc), rc.query.feature) }));
on("POST", "/snapshots", (rc) => {
  const { result, ...rest } = P.createSnapshot(scopeOf(rc), rc.registry, rc.body);
  return rest;
});
on("GET", "/snapshots/:id", (rc) => P.getSnapshot(scopeOf(rc), rc.params.id));
on("PUT", "/snapshots/:id", (rc) => {
  const { result, ...rest } = P.updateSnapshot(scopeOf(rc), rc.params.id, rc.body);
  return rest;
});
on("DELETE", "/snapshots/:id", (rc) => {
  P.deleteSnapshot(scopeOf(rc), rc.params.id);
  return { ok: true };
});

on("GET", "/goals", (rc) => {
  const d = derive(rc);
  return weeklyProgress(rc, d);
});
on("POST", "/goals", (rc) => P.setGoals(scopeOf(rc), rc.body));

on("GET", "/plan", (rc) => ({ items: P.getPlan(scopeOf(rc)) }));
on("POST", "/plan", (rc) => {
  if (rc.body.featureId) needFeature(rc.registry, rc.body.featureId);
  return P.addPlanItem(scopeOf(rc), rc.body);
});
on("PUT", "/plan/:id", (rc) => P.updatePlanItem(scopeOf(rc), rc.params.id, rc.body));
on("DELETE", "/plan/:id", (rc) => {
  P.deletePlanItem(scopeOf(rc), rc.params.id);
  return { ok: true };
});

on("POST", "/time", (rc) => {
  const d = derive(rc);
  if (rc.body.featureId) needFeature(rc.registry, rc.body.featureId);
  return P.addStudyTime(d.S, d.stats.today, rc.body.featureId || null, rc.body.seconds);
});

on("GET", "/notifications", (rc) =>
  N.list(rc.store, rc.user.id, {
    unreadOnly: rc.query.unread === "1",
    limit: intParam(rc.query.limit, 50, 1, 200),
  }),
);
on("POST", "/notifications/read", (rc) => ({
  changed: N.markRead(rc.store, rc.user.id, rc.body.ids === "all" ? "all" : rc.body.ids),
}));
on("DELETE", "/notifications/:id", (rc) => ({
  removed: N.remove(rc.store, rc.user.id, rc.params.id),
}));

on("GET", "/achievements", (rc) => {
  const d = derive(rc);
  const ach = syncAchievements(rc, d);
  return {
    xp: ach.xp,
    level: ach.level,
    xpParts: { ...d.stats.xpParts, achievements: ach.xp - d.stats.baseXp },
    achievements: ach.list,
  };
});

on("GET", "/profile", (rc) => ({
  user: rc.user,
  profile: P.getProfile(scopeOf(rc)),
  goals: P.getGoals(scopeOf(rc)),
  labs: labsOf(rc.registry),
}));
on("POST", "/profile", (rc) => ({
  profile: P.updateProfile(scopeOf(rc), rc.body, labsOf(rc.registry)),
}));

on("GET", "/portfolio", (rc) => {
  const ws = rc.ctx.ws;
  const submissions = ws
    .keys("svc:EVL-004:")
    .map((k) => {
      const st = ws.get(k);
      return {
        taskId: k.slice("svc:EVL-004:".length),
        status: st.status,
        feedback: st.feedback || [],
        versions: st.versions.map(({ content, ...v }) => ({
          ...v,
          sha: v.sha.slice(0, 12),
          preview: String(content).slice(0, 160),
        })),
      };
    })
    .sort((a, b) =>
      String(b.versions.at(-1)?.at || "").localeCompare(String(a.versions.at(-1)?.at || "")),
    );
  const evidence = (ws.get("svc:EVL-005:list") || []).slice().reverse();
  return {
    evidence,
    submissions,
    totals: {
      evidence: evidence.length,
      submissions: submissions.length,
      versions: submissions.reduce((n, s) => n + s.versions.length, 0),
      competent: submissions.filter((s) => s.status === "competent").length,
    },
  };
});

on("GET", "/export", (rc) => {
  const S = scopeOf(rc);
  const taskStates = {};
  for (const k of S.keys("taskstate:")) taskStates[k.slice(10)] = S.get(k);
  return {
    exportedAt: rc.now.toISOString(),
    user: rc.user,
    profile: P.getProfile(S),
    goals: P.getGoals(S),
    favourites: P.getFavourites(S),
    presets: P.listPresets(S),
    notes: P.listNotes(S),
    plan: P.getPlan(S),
    reviews: R.readStore(S),
    time: P.getStudyTime(S),
    achievements: S.get("ach") || {},
    snapshots: P.getSnapshots(S),
    collections: P.getCollections(S),
    tasks: taskStates,
    runs: allRuns(rc.store, rc.user.id),
  };
});

export async function handleLearnerRoute(rc, method, subPath) {
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = subPath.match(r.re);
    if (!m) continue;
    rc.params = Object.fromEntries(
      Object.entries(m.groups || {}).map(([k, v]) => [k, decodeURIComponent(v)]),
    );
    return { status: 200, body: await r.fn(rc) };
  }
  return null;
}

export const ROUTE_COUNT = routes.length;
