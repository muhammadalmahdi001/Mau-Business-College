import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { shingles, jaccard } from "../../core/lib/text.mjs";
export default svc({
  id: "ATT-106",
  lab: "ATTLAB",
  title: "Attachment report similarity & boilerplate screening",
  summary:
    "Compares attachment reports pairwise using word-shingle Jaccard similarity to find copied passages between students, and separately flags paragraphs matching a company/template boilerplate that should not be counted as original work.",
  fields: [
    f("reports", "json", {
      S1: "During the attachment I configured the router and installed the switches in the server room. The network topology was documented using Visio. I learned about VLAN trunking and spanning tree.",
      S2: "During the attachment I configured the router and installed the switches in the server room. The network topology was documented using Visio. I also assisted the helpdesk team with printer faults.",
      S3: "My placement was at a tea factory where I monitored the withering process, recorded moisture readings and helped the quality team with cupping sessions.",
    }),
    f(
      "boilerplate",
      "area",
      "The company is committed to quality service delivery and customer satisfaction.",
    ),
    f("shingleSize", "number", 4),
    f("thresholdPct", "number", 30),
  ],
  run(i) {
    const ids = Object.keys(i.reports);
    need(
      ids.length >= 2 && i.shingleSize >= 2 && i.shingleSize <= 8,
      "need >= 2 reports, shingle size 2-8",
    );
    const sh = Object.fromEntries(ids.map((k) => [k, shingles(i.reports[k], i.shingleSize)])),
      pairs = [];
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        const A = sh[ids[a]],
          B = sh[ids[b]],
          j = jaccard(A, B),
          shared = [...A].filter((x) => B.has(x));
        pairs.push({
          pair: `${ids[a]} vs ${ids[b]}`,
          similarityPct: round(j * 100, 1),
          sharedShingles: shared.length,
          containmentPct: round((shared.length / Math.min(A.size, B.size)) * 100, 1),
          flag: j * 100 >= i.thresholdPct ? "SUSPECT: investigate" : "ok",
          example: shared.slice(0, 3).join(" | "),
        });
      }
    const bp = shingles(i.boilerplate, i.shingleSize);
    return {
      pairs: pairs.sort((x, y) => y.similarityPct - x.similarityPct),
      boilerplateShare: ids.map((k) => ({
        report: k,
        boilerplateSharedPct: bp.size
          ? round(([...sh[k]].filter((x) => bp.has(x)).length / bp.size) * 100, 1)
          : 0,
      })),
      caution:
        "High similarity is a lead, not proof: shared company terminology or a common template can explain overlap. A person must review the matched passages.",
    };
  },
});
