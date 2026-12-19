import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const BLOOM = {
    remember: ["listed", "recalled", "identified", "named", "observed"],
    understand: ["explained", "described", "summarised", "discussed", "interpreted"],
    apply: ["used", "applied", "configured", "installed", "operated", "prepared", "implemented"],
    analyse: [
      "diagnosed",
      "compared",
      "tested",
      "investigated",
      "analysed",
      "troubleshot",
      "audited",
    ],
    evaluate: ["evaluated", "assessed", "recommended", "reviewed", "justified"],
    create: ["designed", "developed", "built", "created", "wrote", "produced", "planned"],
  },
  VAGUE = [
    "helped",
    "assisted",
    "attended",
    "did some",
    "various",
    "etc",
    "general work",
    "learnt a lot",
    "observed only",
    "a few things",
    "stuff",
    "things",
  ];
export default svc({
  id: "ATT-201",
  lab: "ATTLAB",
  title:
    "Logbook entry quality analyser: specificity, action verbs (Bloom level), vague phrases & copy-paste detection",
  summary:
    "Reviews industrial-attachment logbook entries for the evidence supervisors need: measurable detail (numbers, tools, equipment), action verbs mapped to Bloom's taxonomy, vague phrases, entries too short to assess and near-identical days that suggest copy-paste, then gives each entry a score and a concrete rewrite prompt.",
  fields: [
    f("entries", "json", [
      { date: "2026-09-07", text: "Helped with various things in the workshop." },
      {
        date: "2026-09-08",
        text: "Diagnosed a faulty 3-phase motor using a megger (insulation 0.4 MΩ), rewound one coil with the technician and tested it at 415 V.",
      },
      { date: "2026-09-09", text: "Helped with various things in the workshop." },
      {
        date: "2026-09-10",
        text: "Configured 12 Cisco switch ports with VLAN 20, then documented the change in the network register.",
      },
      { date: "2026-09-11", text: "Attended a meeting." },
    ]),
  ],
  run(i) {
    need(
      Array.isArray(i.entries) &&
        i.entries.length >= 2 &&
        i.entries.every((e) => e.date && typeof e.text === "string"),
      "entries[] with date and text",
    );
    const norm = (s) =>
        s
          .toLowerCase()
          .replace(/[^a-z0-9 ]/g, "")
          .replace(/\s+/g, " ")
          .trim(),
      jac = (a, b) => {
        const A = new Set(norm(a).split(" ")),
          B = new Set(norm(b).split(" "));
        const x = [...A].filter((w) => B.has(w)).length;
        return x / (A.size + B.size - x);
      };
    const res = i.entries.map((e, k) => {
      const t = e.text,
        low = t.toLowerCase(),
        words = (t.match(/[A-Za-z']+/g) || []).length,
        nums = (t.match(/\d+(\.\d+)?\s?[A-Za-zΩ%]*/g) || []).length,
        verbs = Object.entries(BLOOM).flatMap(([lv, vs]) =>
          vs.filter((v) => new RegExp(`\\b${v}\\b`).test(low)).map((v) => ({ verb: v, level: lv })),
        ),
        vague = VAGUE.filter((v) => low.includes(v)),
        dup = i.entries
          .map((o, q) => (q < k ? { q, s: jac(t, o.text) } : null))
          .filter((x) => x && x.s >= 0.8),
        top = verbs.length
          ? ["remember", "understand", "apply", "analyse", "evaluate", "create"][
              Math.max(
                ...verbs.map((v) =>
                  ["remember", "understand", "apply", "analyse", "evaluate", "create"].indexOf(
                    v.level,
                  ),
                ),
              )
            ]
          : null;
      let s = 0;
      s += Math.min(30, words * 1.5);
      s += Math.min(25, nums * 12);
      s += verbs.length
        ? 20 + 5 * ["remember", "understand", "apply", "analyse", "evaluate", "create"].indexOf(top)
        : 0;
      s -= vague.length * 12;
      if (dup.length) s -= 40;
      s = Math.max(0, Math.min(100, s));
      const fix = [];
      if (words < 12)
        fix.push("add detail: what exactly was done, with which equipment or software?");
      if (!nums) fix.push("add a measurable fact (quantity, voltage, time, number of users)");
      if (!verbs.length)
        fix.push("start with a specific action verb (configured, diagnosed, designed)");
      if (vague.length) fix.push(`replace vague wording: "${vague.join('", "')}"`);
      if (dup.length)
        fix.push(
          `near-copy of the entry on ${i.entries[dup[0].q].date}: describe what was different today`,
        );
      return {
        date: e.date,
        score: round(s, 0),
        grade:
          s >= 75 ? "strong evidence" : s >= 50 ? "acceptable" : s >= 30 ? "weak" : "insufficient",
        words,
        measurableFacts: nums,
        highestBloomLevel: top || "none",
        vagueWords: vague,
        duplicateOf: dup.map((d) => i.entries[d.q].date),
        rewriteAdvice: fix,
      };
    });
    return {
      entries: res,
      averageScore: round(res.reduce((a, b) => a + b.score, 0) / res.length, 1),
      weakEntries: res.filter((r) => r.score < 50).map((r) => r.date),
      duplicatePairs: res.filter((r) => r.duplicateOf.length).length,
      bloomSpread: Object.fromEntries(
        Object.keys(BLOOM).map((l) => [l, res.filter((r) => r.highestBloomLevel === l).length]),
      ),
      note: "A keyword analyser cannot judge whether a claim is true: supervisors must still verify and sign. The score only flags entries that cannot be assessed as written.",
    };
  },
});
