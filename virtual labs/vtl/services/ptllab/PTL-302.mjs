import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { parseTable, toCsv } from "../../core/lib/csv.mjs";
const STOP = new Set(
  "a an and are as at be by for from has have in into is it its of on or that the their this to with using use used can will you your we our per via within without during after before".split(
    " ",
  ),
);
const stem = (w) =>
  w.replace(/(ations?|ation|ings?|ing|ers?|ed|es|s)$/i, (m, _s, off) => (off >= 3 ? "" : m));
export const tokens = (t) =>
  String(t)
    .toLowerCase()
    .replace(/[^a-z0-9+#. ]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
const SAMPLE = `unit_code,unit_title,programme,level,credit_factor,performance_criteria,practical
SAMPLE-ICT-01,Configure network devices,Diploma in ICT,6,4,"routers and switches are configured; VLANs and IP addressing configured; device configuration backed up and restored",yes
SAMPLE-ICT-02,Install and configure operating systems,Diploma in ICT,6,3,"hardware requirements checked; disk partitioned; operating system installed; updates applied",yes
SAMPLE-ICT-03,Design and implement databases,Diploma in ICT,6,4,"relational schema designed; SQL queries written; transactions and constraints applied",no
SAMPLE-ICT-04,Apply cyber security controls,Diploma in ICT,6,3,"vulnerabilities identified in authorised systems; access controls applied; security incidents recorded",yes
SAMPLE-BUS-01,Prepare financial records,Diploma in Business,5,3,"cash received and banked; till reconciled; financial statements prepared",yes
SAMPLE-BUS-02,Manage records and archives,Diploma in Business,5,2,"records classified and labelled; files tracked in and out; records digitised and preserved",yes
SAMPLE-GEN-01,Underwater basket weaving,Certificate in Crafts,4,2,"reeds harvested; baskets woven below the waterline",yes`;
const PHYS =
  /practical|workplace|attachment|install|hardware|workshop|lab|cash|scan|archive|network device/i;
export function mapUnits(
  units,
  feats,
  { threshold = 0.12, perFeature = 3, overrides = {}, exclude = {} } = {},
) {
  const docs = [
      ...units.map((u) => ({
        k: "u",
        id: u.unit_code,
        t: tokens(
          `${u.unit_title} ${u.unit_title} ${u.performance_criteria || ""} ${u.elements || ""}`,
        ),
      })),
      ...feats.map((s) => ({ k: "f", id: s.id, t: tokens(`${s.title} ${s.title} ${s.summary}`) })),
    ],
    N = docs.length,
    df = new Map();
  for (const d of docs) for (const w of new Set(d.t)) df.set(w, (df.get(w) || 0) + 1);
  const vec = (d) => {
      const tf = new Map();
      for (const w of d.t) tf.set(w, (tf.get(w) || 0) + 1);
      const v = new Map();
      let n = 0;
      for (const [w, c] of tf) {
        const x = (1 + Math.log(c)) * Math.log(1 + N / df.get(w));
        v.set(w, x);
        n += x * x;
      }
      return { v, n: Math.sqrt(n) || 1 };
    },
    V = docs.map(vec),
    cos = (a, b) => {
      let s = 0;
      const [x, y] = a.v.size < b.v.size ? [a, b] : [b, a];
      for (const [w, p] of x.v) {
        const q = y.v.get(w);
        if (q) s += p * q;
      }
      return s / (a.n * b.n);
    };
  const U = docs.map((d, k) => k).filter((k) => docs[k].k === "u"),
    F = docs.map((d, k) => k).filter((k) => docs[k].k === "f"),
    links = []; // {unit, feature, score, source}
  for (const fk of F) {
    const scored = U.map((uk) => ({
      unit: docs[uk].id,
      feature: docs[fk].id,
      score: cos(V[uk], V[fk]),
    }))
      .filter((x) => x.score >= threshold && !(exclude[x.unit] || []).includes(x.feature))
      .sort((a, b) => b.score - a.score)
      .slice(0, perFeature);
    for (const s of scored) links.push({ ...s, source: "text similarity" });
  }
  for (const [u, list] of Object.entries(overrides))
    for (const fid of list) {
      const ex = links.find((l) => l.unit === u && l.feature === fid);
      if (ex) ex.source = "trainer override";
      else links.push({ unit: u, feature: fid, score: 1, source: "trainer override" });
    }
  return links;
}
export default svc({
  id: "PTL-302",
  lab: "PTLLAB",
  title:
    "Unit-of-competency mapping: link every service to the units it supports, find gaps, export the traceability CSV",
  summary:
    "Takes the official unit inventory as CSV (unit code, title, programme, level, credit factor, performance criteria, practical flag) and maps each VTL service to the units it helps teach using TF-IDF cosine similarity over the unit titles/criteria and the service titles/summaries, with a confidence threshold, a cap per service, trainer overrides and exclusions. It reports covered, thin and uncovered units, services that support no unit, and writes the VTL_UNIT_TO_FEATURE_TRACEABILITY.csv columns (with the practical/workplace flag) ready to file. It does not invent unit codes: the mapping is only as accurate as the inventory you give it.",
  actor: "trainer",
  stateful: true,
  untested:
    "the official CDACC unit inventory and master specification were not available, so the engine was exercised on a clearly labelled SAMPLE inventory (codes start SAMPLE-) and on units derived from VTL's own services; the real CDACC codes, titles and criteria must be supplied and the suggested links reviewed by a trainer before any accreditation use.",
  fields: [
    f(
      "inventory",
      "area",
      SAMPLE,
      "unit inventory CSV (header: unit_code,unit_title,programme,level,credit_factor,performance_criteria,practical)",
    ),
    f("threshold", "number", 0.12, "minimum similarity 0.02-0.9"),
    f("perFeature", "number", 3, "max units per service"),
    f("overrides", "json", {}, '{"UNIT":["SVC-ID",...]} forced links'),
    f("exclude", "json", {}, '{"UNIT":["SVC-ID",...]} rejected links'),
    f("labs", "json", [], "limit to these lab codes (empty = all)"),
    f("save", "text", "no", "store the mapping for the register", ["no", "yes"]),
  ],
  run(i, ctx) {
    need(
      i.threshold >= 0.02 && i.threshold <= 0.9 && i.perFeature >= 1 && i.perFeature <= 10,
      "threshold 0.02-0.9, perFeature 1-10",
    );
    const rows = parseTable(i.inventory);
    need(rows.length <= 2000, "inventory too large (2000 units maximum)");
    const seen = new Set();
    for (const u of rows) {
      need(u.unit_code && u.unit_title, "every row needs unit_code and unit_title");
      need(!seen.has(u.unit_code), `duplicate unit code ${u.unit_code}`);
      seen.add(u.unit_code);
    }
    const feats = [...ctx.registry.values()]
      .filter((s) => !i.labs.length || i.labs.includes(s.lab))
      .map((s) => ({ id: s.id, lab: s.lab, title: s.title, summary: s.summary }));
    need(feats.length, "no services match the lab filter");
    for (const u of Object.keys({ ...i.overrides, ...i.exclude }))
      need(seen.has(u), `override/exclude names unknown unit ${u}`);
    const links = mapUnits(rows, feats, {
        threshold: i.threshold,
        perFeature: i.perFeature,
        overrides: i.overrides,
        exclude: i.exclude,
      }),
      byUnit = {},
      byFeat = {};
    for (const l of links) {
      (byUnit[l.unit] ||= []).push(l);
      (byFeat[l.feature] ||= []).push(l);
    }
    const status = (u) => {
        const n = (byUnit[u] || []).length;
        return n === 0 ? "gap" : n < 3 ? "partial" : "covered";
      },
      labOf = Object.fromEntries(feats.map((x) => [x.id, x.lab]));
    const out = rows.map((u) => {
      const L = (byUnit[u.unit_code] || []).sort((a, b) => b.score - a.score);
      return {
        unit_code: u.unit_code,
        unit_title: u.unit_title,
        programme: u.programme || "",
        level: u.level || "",
        credit_factor: u.credit_factor || "",
        practical_outcome: u.performance_criteria ? u.performance_criteria.split(/;\s*/)[0] : "",
        feature_ids: L.map((l) => l.feature).join(" "),
        assessment_route: L.length
          ? "portal assessment + workplace verification where practical"
          : "none yet",
        physical_or_workplace_required: (
          u.practical
            ? /^(y|yes|true|1)$/i.test(u.practical)
            : PHYS.test(`${u.unit_title} ${u.performance_criteria}`)
        )
          ? "yes"
          : "no",
        status: status(u.unit_code),
        _top: L.slice(0, 5).map((l) => ({
          feature: l.feature,
          lab: labOf[l.feature],
          score: round(l.score, 3),
          confidence: l.score >= 0.35 ? "high" : l.score >= 0.2 ? "medium" : "low",
          source: l.source,
        })),
      };
    });
    const csv = toCsv([
      [
        "unit_code",
        "unit_title",
        "programme",
        "level",
        "credit_factor",
        "practical_outcome",
        "feature_ids",
        "assessment_route",
        "physical_or_workplace_required",
        "status",
      ],
      ...out.map((r) =>
        [
          "unit_code",
          "unit_title",
          "programme",
          "level",
          "credit_factor",
          "practical_outcome",
          "feature_ids",
          "assessment_route",
          "physical_or_workplace_required",
          "status",
        ].map((k) => r[k]),
      ),
    ]);
    const orphans = feats.filter((x) => !byFeat[x.id]).map((x) => x.id);
    if (i.save === "yes") {
      ctx.sys.put("unit-map", {
        savedAt: ctx.now().toISOString(),
        links: links.map((l) => ({
          unit: l.unit,
          feature: l.feature,
          score: round(l.score, 3),
          source: l.source,
        })),
      });
      ctx.audit("unitmap.save", "PTL-302", { links: links.length });
    }
    return {
      units: rows.length,
      services: feats.length,
      links: links.length,
      covered: out.filter((r) => r.status === "covered").length,
      partial: out.filter((r) => r.status === "partial").length,
      gaps: out.filter((r) => r.status === "gap").map((r) => `${r.unit_code} ${r.unit_title}`),
      servicesSupportingNoUnit: orphans.length,
      sampleOrphans: orphans.slice(0, 12),
      units_detail: out.map(({ _top, ...r }) => ({
        unit: r.unit_code,
        title: r.unit_title,
        status: r.status,
        practical: r.physical_or_workplace_required,
        topServices: _top,
      })),
      csv,
      saved: i.save === "yes",
      note: "Suggestions, not accreditation decisions: review low-confidence links, add overrides for what you know, and keep units with gap status on the plan for new content or a workplace route.",
    };
  },
});
