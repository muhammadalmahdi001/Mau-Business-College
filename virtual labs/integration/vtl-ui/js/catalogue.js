// Turns the lab's raw service list into what a person browses: areas, exercises, human names. Feature codes stay internal:
// they are kept only so a request can be sent, and are scrubbed from every piece of text that reaches the screen.
import { listServices } from "./api.js";
import { humanize, slugify } from "./labels.js";

const isPrim = (v) => v === null || ["string", "number", "boolean"].includes(typeof v);
const isRecord = (x) => x && typeof x === "object" && !Array.isArray(x);

/** Which editor suits a JSON input, judged from its example value. */
export function jsonKind(d) {
  if (Array.isArray(d)) {
    if (!d.length) return "structured";
    if (d.every((x) => typeof x === "number")) return "numbers";
    if (d.every((x) => typeof x === "string")) return "strings";
    if (d.every((x) => isRecord(x) && Object.values(x).every(isPrim))) {
      const n = new Set(d.flatMap(Object.keys)).size;
      return n > 0 && n <= 14 ? "records" : "tree";
    }
    if (
      d.every((r) => Array.isArray(r) && r.length && r.every((x) => typeof x === "number")) &&
      new Set(d.map((r) => r.length)).size === 1
    )
      return "matrix";
    return d.every(isRecord) && JSON.stringify(d).length < 14000 ? "tree" : "structured";
  }
  if (isRecord(d)) {
    const v = Object.values(d);
    if (v.length && v.length <= 40 && v.every(isPrim)) return "keyvalue";
    if (v.length && JSON.stringify(d).length < 14000) return "tree";
  }
  return "structured";
}
export const fieldKind = (f) =>
  Array.isArray(f.options)
    ? "select"
    : f.type === "number"
      ? "number"
      : f.type === "area"
        ? "longtext"
        : f.type === "json"
          ? jsonKind(f.default)
          : "text";

export function buildModel(cat, services) {
  const hidden = new Set(cat.hidden.ids),
    unlisted = new Set(cat.unlisted.ids);
  const prefixes = [
    ...new Set([
      ...services.map((s) => s.id.split("-")[0]),
      ...cat.hidden.prefixes.map((p) => p.replace(/-$/, "")),
      "PTL",
    ]),
  ];
  const code = new RegExp(`\\s*\\(?\\b(?:${prefixes.join("|")})-\\d{1,3}\\b\\)?`, "g");
  const scrub = (t) =>
    String(t ?? "")
      .replace(code, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      .trim();

  const areas = new Map(),
    exercises = [],
    byId = new Map();
  for (const [lab, a] of Object.entries(cat.areas))
    areas.set(lab, { id: lab, slug: slugify(a.name), name: a.name, blurb: a.blurb, exercises: [] });
  const groupOf = (lab) => cat.groups.find((g) => g.areas.includes(lab));
  for (const s of services) {
    if (hidden.has(s.id) || cat.hidden.prefixes.some((p) => s.id.startsWith(p))) continue;
    const area = areas.get(s.lab);
    if (!area) continue;
    const ov = cat.overrides?.[s.id] || {},
      fo = (n) => cat.fieldOverrides?.[`${s.id}.${n}`] || {};
    const ex = {
      id: s.id,
      areaId: area.id,
      areaSlug: area.slug,
      area: area.name,
      title: ov.title || scrub(s.title),
      summary: ov.summary || scrub(s.summary),
      audience: s.actor === "student" ? "learner" : "staff",
      stateful: !!s.stateful,
      unlisted: unlisted.has(s.id),
      tool: cat.tools[s.id] || null,
      fields: s.fields.map((f) => ({
        name: f.name,
        label: humanize(f.name),
        hint: f.label && f.label !== f.name ? scrub(f.label) : "",
        type: f.type,
        kind: fieldKind(f),
        default: f.default,
        options: f.options,
        ...fo(f.name),
      })),
    };
    byId.set(ex.id, ex);
    if (!ex.unlisted) {
      exercises.push(ex);
      area.exercises.push(ex);
    }
  }
  for (const a of areas.values()) {
    // stable, readable order and unique web addresses inside an area
    a.exercises.sort((x, y) => x.title.localeCompare(y.title));
    const seen = new Map();
    for (const ex of a.exercises) {
      const base = slugify(ex.title);
      const n = (seen.get(base) || 0) + 1;
      seen.set(base, n);
      ex.slug = n === 1 ? base : `${base}-${n}`;
    }
  }
  // Advice from the lab sometimes points at another exercise by its code. People should read its name instead.
  const short = (e) =>
    e.title
      .split(/[:(\u2013\u2014]/)[0]
      .trim()
      .slice(0, 50);
  const codeG = new RegExp(`\\b(?:${prefixes.join("|")})-\\d{1,3}\\b(?![\\w-])`, "g");
  const OPERATOR =
    "This optional check is switched off in this Lab. Ask your administrator if you need it.";
  const mention = (t0) => {
    const t = String(t0 ?? "");
    return /\bVTL_[A-Z_]+/.test(t) ? OPERATOR : plain(t);
  }; // operator settings are not for learners
  const plain = (t) =>
    String(t ?? "")
      .replace(/\bmp_[0-9a-f]{32}\b/g, "your account")
      .replace(codeG, (c) => {
        const e = byId.get(c);
        return e && !e.unlisted ? `\u201C${short(e)}\u201D` : "\u0000";
      })
      .replace(/\s*\(\s*(?:see|cf\.?|per|via)?\s*\u0000\s*\)/g, "")
      .replace(/\s*\u0000/g, "")
      .replace(/\(\s*\)/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([.,;:)])/g, "$1");
  const groups = cat.groups
    .map((g) => ({
      id: g.id,
      name: g.name,
      areas: g.areas
        .map((l) => areas.get(l))
        .filter((a) => a && a.exercises.some((e) => e.audience === "learner")),
    }))
    .filter((g) => g.areas.length);
  const areaBySlug = new Map([...areas.values()].map((a) => [a.slug, a]));
  const learner = exercises.filter((e) => e.audience === "learner"),
    staff = exercises.filter((e) => e.audience === "staff");
  return {
    areas: [...areas.values()],
    groups,
    exercises,
    learner,
    staff,
    byId,
    areaBySlug,
    scrub,
    text: mention,
    catalogue: cat,
    exercise: (areaSlug, slug) =>
      areaBySlug.get(areaSlug)?.exercises.find((e) => e.slug === slug) || null,
    tool: (name) =>
      exercises.find((e) => e.tool === name) ||
      byId.get(Object.entries(cat.tools).find(([, v]) => v === name)?.[0]) ||
      null,
    href: (ex) => `#/labs/${ex.areaSlug}/${ex.slug}`,
    areaHref: (a) => `#/labs/${a.slug}`,
    search(q) {
      const t = String(q).toLowerCase().split(/\s+/).filter(Boolean);
      if (!t.length) return [];
      return exercises.filter((e) => {
        const hay = `${e.title} ${e.summary} ${e.area}`.toLowerCase();
        return t.every((w) => hay.includes(w));
      });
    },
  };
}
export async function loadModel() {
  const [cat, services] = await Promise.all([
    fetch("/vtl/catalogue.json", { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error("catalogue");
      return r.json();
    }),
    listServices(),
  ]);
  return buildModel(cat, services);
}
