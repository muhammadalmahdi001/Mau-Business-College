// Personal learner data: profile/settings, favourites, presets, journal notes, goals and the study plan.
// Each function takes the learner's store scope `S` (store.scope(`learner:<id>`)).
import { VErr } from "../util.mjs";
import { cleanTags, cleanText, clamp, matches, requireText, uid } from "./util.mjs";

export const DEFAULT_PROFILE = Object.freeze({
  displayName: "",
  theme: "system",
  density: "comfortable",
  defaultLab: "ALL",
  tzOffsetMin: 0,
  showTips: true,
  reducedMotion: false,
  enrolled: [],
  welcomed: false,
  lang: "en",
  fontScale: 100,
  contrast: "normal",
  font: "system",
  restDays: [],
  mutedTypes: [],
});
export const DEFAULT_GOALS = Object.freeze({ weeklyRuns: 15, weeklyFeatures: 4, dailyMinutes: 30 });

const THEMES = ["system", "light", "dark"];
const DENSITIES = ["comfortable", "compact"];
export const LANGS = ["en", "sw"];

export function getProfile(S) {
  return { ...DEFAULT_PROFILE, ...(S.get("profile") || {}) };
}

export function updateProfile(S, patch, knownLabs = []) {
  const cur = getProfile(S);
  const next = { ...cur };
  if ("displayName" in patch) next.displayName = cleanText(patch.displayName, 60, "display name");
  if ("theme" in patch) {
    if (!THEMES.includes(patch.theme)) throw new VErr(`theme must be one of ${THEMES.join(", ")}`);
    next.theme = patch.theme;
  }
  if ("density" in patch) {
    if (!DENSITIES.includes(patch.density))
      throw new VErr(`density must be one of ${DENSITIES.join(", ")}`);
    next.density = patch.density;
  }
  if ("defaultLab" in patch) {
    if (patch.defaultLab !== "ALL" && knownLabs.length && !knownLabs.includes(patch.defaultLab))
      throw new VErr("Unknown lab");
    next.defaultLab = patch.defaultLab;
  }
  if ("tzOffsetMin" in patch) {
    const n = Number(patch.tzOffsetMin);
    if (!Number.isFinite(n) || Math.abs(n) > 14 * 60)
      throw new VErr("tzOffsetMin must be within ±840");
    next.tzOffsetMin = Math.round(n);
  }
  if ("lang" in patch) {
    if (!LANGS.includes(patch.lang)) throw new VErr(`lang must be one of ${LANGS.join(", ")}`);
    next.lang = patch.lang;
  }
  if ("fontScale" in patch) {
    const n = Math.round(Number(patch.fontScale));
    if (!Number.isFinite(n) || n < 85 || n > 160)
      throw new VErr("fontScale must be between 85 and 160 (percent)");
    next.fontScale = n;
  }
  if ("contrast" in patch) {
    if (!["normal", "high"].includes(patch.contrast))
      throw new VErr("contrast must be normal or high");
    next.contrast = patch.contrast;
  }
  if ("font" in patch) {
    if (!["system", "readable"].includes(patch.font))
      throw new VErr("font must be system or readable");
    next.font = patch.font;
  }
  if ("mutedTypes" in patch) {
    const allowed = ["achievement", "digest"];
    const list = Array.isArray(patch.mutedTypes)
      ? [...new Set(patch.mutedTypes.map(String))]
      : null;
    if (!list || list.some((x) => !allowed.includes(x)))
      throw new VErr(
        `mutedTypes may only contain: ${allowed.join(", ")}. Task, feedback and deadline notices cannot be muted.`,
      );
    next.mutedTypes = list;
  }
  for (const k of ["showTips", "reducedMotion", "welcomed"]) if (k in patch) next[k] = !!patch[k];
  S.put("profile", next);
  return next;
}

// ---- favourites ----
export const getFavourites = (S) => S.get("favs") || [];
export function setFavourite(S, featureId, on) {
  const favs = getFavourites(S).filter((f) => f !== featureId);
  const next = on ? [featureId, ...favs].slice(0, 100) : favs;
  S.put("favs", next);
  return next;
}

// ---- presets: named saved inputs per feature ----
const PRESET_LIMIT = 20;
export function listPresets(S, featureId) {
  const all = S.get("presets") || {};
  return featureId ? all[featureId] || [] : all;
}
export function savePreset(S, featureId, name, input) {
  const label = requireText(name, 60, "preset name");
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new VErr("input must be an object");
  const json = JSON.stringify(input);
  if (json.length > 30000) throw new VErr("Preset is too large (max 30 KB)");
  const all = S.get("presets") || {};
  const mine = (all[featureId] || []).filter((p) => p.name.toLowerCase() !== label.toLowerCase());
  const item = { id: uid("p_"), name: label, input, createdAt: new Date().toISOString() };
  all[featureId] = [item, ...mine].slice(0, PRESET_LIMIT);
  S.put("presets", all);
  return item;
}
export function deletePreset(S, featureId, presetId) {
  const all = S.get("presets") || {};
  const before = all[featureId] || [];
  all[featureId] = before.filter((p) => p.id !== presetId);
  S.put("presets", all);
  return before.length - all[featureId].length;
}

// ---- journal notes ----
const NOTE_LIMIT = 500;
export function listNotes(S, { featureId, tag, q } = {}) {
  let notes = S.get("notes") || [];
  if (featureId) notes = notes.filter((n) => n.featureId === featureId);
  if (tag) notes = notes.filter((n) => n.tags.includes(tag));
  if (q) notes = notes.filter((n) => matches(q, n.title, n.body, n.tags.join(" ")));
  return notes
    .slice()
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (a.updatedAt < b.updatedAt ? 1 : -1));
}
export function noteCount(S) {
  return (S.get("notes") || []).length;
}
export function createNote(S, { featureId = null, title, body, tags, runId = null }) {
  const notes = S.get("notes") || [];
  if (notes.length >= NOTE_LIMIT)
    throw new VErr(`You have reached the ${NOTE_LIMIT}-note limit. Delete old notes first.`);
  const now = new Date().toISOString();
  const note = {
    id: uid("note_"),
    featureId: featureId || null,
    runId: runId || null,
    title: requireText(title, 120, "title"),
    body: cleanText(body, 8000, "note"),
    tags: cleanTags(tags),
    pinned: false,
    createdAt: now,
    updatedAt: now,
  };
  S.put("notes", [...notes, note]);
  return note;
}
export function updateNote(S, id, patch) {
  const notes = S.get("notes") || [];
  const i = notes.findIndex((n) => n.id === id);
  if (i < 0) throw new VErr("Note not found", undefined, 404);
  const n = { ...notes[i] };
  if ("title" in patch) n.title = requireText(patch.title, 120, "title");
  if ("body" in patch) n.body = cleanText(patch.body, 8000, "note");
  if ("tags" in patch) n.tags = cleanTags(patch.tags);
  if ("pinned" in patch) n.pinned = !!patch.pinned;
  n.updatedAt = new Date().toISOString();
  notes[i] = n;
  S.put("notes", notes);
  return n;
}
export function deleteNote(S, id) {
  const notes = S.get("notes") || [];
  const next = notes.filter((n) => n.id !== id);
  if (next.length === notes.length) throw new VErr("Note not found", undefined, 404);
  S.put("notes", next);
}
export function noteTags(S) {
  const counts = {};
  for (const n of S.get("notes") || []) for (const t of n.tags) counts[t] = (counts[t] || 0) + 1;
  return Object.entries(counts)
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

// ---- goals ----
export const getGoals = (S) => ({ ...DEFAULT_GOALS, ...(S.get("goals") || {}) });
export function setGoals(S, patch) {
  const cur = getGoals(S);
  const bounds = { weeklyRuns: [1, 500], weeklyFeatures: [1, 100], dailyMinutes: [5, 600] };
  for (const [k, [lo, hi]] of Object.entries(bounds)) {
    if (k in patch) {
      const n = Math.round(Number(patch[k]));
      if (!Number.isFinite(n) || n < lo || n > hi)
        throw new VErr(`${k} must be between ${lo} and ${hi}`);
      cur[k] = n;
    }
  }
  S.put("goals", cur);
  return cur;
}

// ---- study plan ----
const PLAN_LIMIT = 300;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const getPlan = (S) =>
  (S.get("plan") || [])
    .slice()
    .sort((a, b) => (a.day + (a.start || "")).localeCompare(b.day + (b.start || "")));
export function addPlanItem(S, { day, title, featureId = null, minutes = 30, start = "" }) {
  if (!DAY.test(String(day))) throw new VErr("day must be YYYY-MM-DD");
  if (start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(start))
    throw new VErr("start must be HH:MM (24 hour)");
  const plan = S.get("plan") || [];
  if (plan.length >= PLAN_LIMIT)
    throw new VErr(`Plan is full (${PLAN_LIMIT} items). Remove finished items.`);
  const item = {
    id: uid("plan_"),
    day,
    title: requireText(title, 120, "title"),
    featureId: featureId || null,
    minutes: clamp(Math.round(Number(minutes) || 30), 5, 480),
    start,
    done: false,
    createdAt: new Date().toISOString(),
  };
  S.put("plan", [...plan, item]);
  return item;
}
export function updatePlanItem(S, id, patch) {
  const plan = S.get("plan") || [];
  const i = plan.findIndex((p) => p.id === id);
  if (i < 0) throw new VErr("Plan item not found", undefined, 404);
  const p = { ...plan[i] };
  if ("done" in patch) p.done = !!patch.done;
  if ("title" in patch) p.title = requireText(patch.title, 120, "title");
  if ("day" in patch) {
    if (!DAY.test(String(patch.day))) throw new VErr("day must be YYYY-MM-DD");
    p.day = patch.day;
  }
  if ("minutes" in patch) p.minutes = clamp(Math.round(Number(patch.minutes) || 30), 5, 480);
  if ("start" in patch) {
    if (patch.start && !/^([01]\d|2[0-3]):[0-5]\d$/.test(patch.start))
      throw new VErr("start must be HH:MM (24 hour)");
    p.start = patch.start || "";
  }
  plan[i] = p;
  S.put("plan", plan);
  return p;
}
export function deletePlanItem(S, id) {
  const plan = S.get("plan") || [];
  const next = plan.filter((p) => p.id !== id);
  if (next.length === plan.length) throw new VErr("Plan item not found", undefined, 404);
  S.put("plan", next);
}

// ---- study time ----
export function addStudyTime(S, day, featureId, seconds) {
  const sec = Math.round(Number(seconds));
  if (!Number.isFinite(sec) || sec < 1 || sec > 4 * 3600)
    throw new VErr("seconds must be between 1 and 14400");
  const t = S.get("time") || {};
  const d = (t[day] ||= { total: 0, byFeature: {} });
  d.total += sec;
  if (featureId) d.byFeature[featureId] = (d.byFeature[featureId] || 0) + sec;
  const keep = Object.keys(t).sort().slice(-400);
  const trimmed = {};
  for (const k of keep) trimmed[k] = t[k];
  S.put("time", trimmed);
  return d;
}
export const getStudyTime = (S) => S.get("time") || {};

// ---- rest days ----
const REST_PER_MONTH = 4;
/**
 * Declare (or withdraw) a day off. A rest day may be today, one of the last two days, or up to a
 * week ahead, and each calendar month allows four, so it protects a streak without erasing it.
 */
export function setRestDay(S, day, on, today) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new VErr("day must be YYYY-MM-DD");
  const span = Math.round(
    (Date.parse(`${day}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86400000,
  );
  if (span < -2 || span > 7)
    throw new VErr("A rest day can be set from two days ago up to a week ahead");
  const p = getProfile(S);
  const set = new Set(p.restDays);
  if (on) {
    if (
      !set.has(day) &&
      [...set].filter((d) => d.slice(0, 7) === day.slice(0, 7)).length >= REST_PER_MONTH
    )
      throw new VErr(`You can take ${REST_PER_MONTH} rest days a month`, undefined, 409);
    set.add(day);
  } else set.delete(day);
  const keep = [...set]
    .filter(
      (d) =>
        Math.abs(Date.parse(`${d}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) < 400 * 86400000,
    )
    .sort();
  S.put("profile", { ...p, restDays: keep });
  return keep;
}

// ---- collections: named, ordered sets of features (e.g. "Exam revision") ----
const COLLECTION_LIMIT = 20;
const COLLECTION_ITEMS = 60;
export const getCollections = (S) => S.get("collections") || [];

export function createCollection(S, name, registry) {
  const list = getCollections(S);
  if (list.length >= COLLECTION_LIMIT)
    throw new VErr(`You can keep ${COLLECTION_LIMIT} collections. Delete one first.`);
  const label = requireText(name, 50, "name");
  if (list.some((c) => c.name.toLowerCase() === label.toLowerCase()))
    throw new VErr("You already have a collection with that name", undefined, 409);
  const c = { id: uid("col_"), name: label, featureIds: [], createdAt: new Date().toISOString() };
  S.put("collections", [...list, c]);
  return c;
}

/** patch: { name?, add?: id[], remove?: id[], order?: id[] }. Unknown features are rejected. */
export function updateCollection(S, id, patch, registry) {
  const list = getCollections(S);
  const i = list.findIndex((c) => c.id === id);
  if (i < 0) throw new VErr("Collection not found", undefined, 404);
  const c = { ...list[i], featureIds: [...list[i].featureIds] };
  const known = (f) => {
    if (!registry.has(f) || registry.get(f).actor !== "student")
      throw new VErr(`Unknown feature: ${f}`, undefined, 404);
    return f;
  };
  if ("name" in patch) {
    const label = requireText(patch.name, 50, "name");
    if (list.some((x, k) => k !== i && x.name.toLowerCase() === label.toLowerCase()))
      throw new VErr("You already have a collection with that name", undefined, 409);
    c.name = label;
  }
  for (const f of patch.add || []) if (!c.featureIds.includes(known(f))) c.featureIds.push(f);
  if (c.featureIds.length > COLLECTION_ITEMS)
    throw new VErr(`A collection holds at most ${COLLECTION_ITEMS} features`);
  if (patch.remove) c.featureIds = c.featureIds.filter((f) => !patch.remove.includes(f));
  if (patch.order) {
    const want = patch.order.map(String);
    if (
      want.length !== c.featureIds.length ||
      new Set(want).size !== want.length ||
      want.some((f) => !c.featureIds.includes(f))
    )
      throw new VErr("order must list exactly the features in the collection");
    c.featureIds = want;
  }
  list[i] = c;
  S.put("collections", list);
  return c;
}

export function deleteCollection(S, id) {
  const list = getCollections(S);
  const next = list.filter((c) => c.id !== id);
  if (next.length === list.length) throw new VErr("Collection not found", undefined, 404);
  S.put("collections", next);
}

// ---- result snapshots: the run log keeps inputs only, so a learner can keep a full result here ----
const SNAPSHOT_LIMIT = 40;
const SNAPSHOT_MAX_CHARS = 60000;
export const getSnapshots = (S) => S.get("snapshots") || [];

export function createSnapshot(S, registry, { featureId, input, result, note, title }) {
  const svc = registry.get(featureId);
  if (!svc || svc.actor !== "student")
    throw new VErr(`Unknown feature: ${featureId}`, undefined, 404);
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new VErr("input must be an object");
  if (result === undefined) throw new VErr("result is required");
  const text = JSON.stringify(result);
  if (text.length > SNAPSHOT_MAX_CHARS)
    throw new VErr(
      `This result is too large to keep (${Math.round(text.length / 1000)} KB; the limit is 60 KB). Save the inputs as a preset instead.`,
    );
  if (JSON.stringify(input).length > 30000)
    throw new VErr("The inputs are too large to keep (max 30 KB)");
  const list = getSnapshots(S);
  if (list.length >= SNAPSHOT_LIMIT)
    throw new VErr(
      `You can keep ${SNAPSHOT_LIMIT} snapshots. Delete an old one first.`,
      undefined,
      409,
    );
  const snap = {
    id: uid("snap_"),
    featureId,
    title: cleanText(title, 80, "title") || svc.title,
    input,
    result,
    note: cleanText(note, 1000, "note"),
    createdAt: new Date().toISOString(),
  };
  S.put("snapshots", [...list, snap]);
  return snap;
}

export const listSnapshots = (S, featureId) =>
  getSnapshots(S)
    .filter((x) => !featureId || x.featureId === featureId)
    .map(({ result, ...rest }) => ({ ...rest, bytes: JSON.stringify(result).length }))
    .reverse();

export function getSnapshot(S, id) {
  const snap = getSnapshots(S).find((x) => x.id === id);
  if (!snap) throw new VErr("Snapshot not found", undefined, 404);
  return snap;
}

export function updateSnapshot(S, id, patch) {
  const list = getSnapshots(S);
  const i = list.findIndex((x) => x.id === id);
  if (i < 0) throw new VErr("Snapshot not found", undefined, 404);
  const snap = { ...list[i] };
  if ("note" in patch) snap.note = cleanText(patch.note, 1000, "note");
  if ("title" in patch) snap.title = requireText(patch.title, 80, "title");
  list[i] = snap;
  S.put("snapshots", list);
  return snap;
}

export function deleteSnapshot(S, id) {
  const list = getSnapshots(S);
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) throw new VErr("Snapshot not found", undefined, 404);
  S.put("snapshots", next);
}
