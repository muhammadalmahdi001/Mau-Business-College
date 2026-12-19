import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "RM-101",
  lab: "RMLAB",
  title: "File classification scheme validator",
  summary:
    "Validates a hierarchical numeric file classification scheme: unique codes, parent-child code consistency, depth limit, orphan/gap detection, title duplication and retention-rule inheritance, and assigns each filed document a classification by keyword.",
  fields: [
    f("scheme", "json", [
      { code: "100", title: "Administration", retention: "permanent" },
      { code: "100/1", title: "Policies", retention: "permanent" },
      { code: "100/2", title: "Meetings", retention: "7y" },
      { code: "200", title: "Finance", retention: "7y" },
      { code: "200/1", title: "Budgets", retention: "7y" },
      { code: "200/3", title: "Meetings", retention: "7y" },
      { code: "300/1/2", title: "Orphan series", retention: "5y" },
      { code: "200", title: "Duplicate code", retention: "1y" },
    ]),
    f("maxDepth", "number", 3),
    f("documents", "json", [
      { id: "D1", text: "Approved budget estimates for 2027" },
      { id: "D2", text: "Minutes of the board meeting" },
      { id: "D3", text: "Student lunch menu" },
    ]),
  ],
  run(i) {
    const issues = [],
      seen = new Map(),
      codes = new Set(i.scheme.map((s) => s.code));
    i.scheme.forEach((s) => {
      const parts = s.code.split("/");
      if (seen.has(s.code))
        issues.push({ code: s.code, problem: `duplicate code (also "${seen.get(s.code)}")` });
      seen.set(s.code, s.title);
      if (parts.length > i.maxDepth)
        issues.push({ code: s.code, problem: `depth ${parts.length} exceeds ${i.maxDepth}` });
      if (parts.length > 1) {
        const parent = parts.slice(0, -1).join("/");
        if (!codes.has(parent))
          issues.push({ code: s.code, problem: `orphan: parent ${parent} does not exist` });
      }
    });
    const sib = {};
    i.scheme.forEach((s) => {
      const p = s.code.split("/").slice(0, -1).join("/");
      (sib[p] ||= []).push(s);
    });
    for (const [p, arr] of Object.entries(sib)) {
      const t = {};
      arr.forEach((s) => {
        (t[s.title.toLowerCase()] ||= []).push(s.code);
      });
      for (const [ti, cs] of Object.entries(t))
        if (cs.length > 1 && new Set(cs).size > 1)
          issues.push({
            code: cs.join(", "),
            problem: `same title "${ti}" used twice under ${p || "top level"}`,
          });
      const nums = arr
          .map((s) => +s.code.split("/").pop())
          .filter(Number.isFinite)
          .sort((a, b) => a - b),
        gaps = [];
      for (let k = 1; k < nums.length; k++)
        if (nums[k] - nums[k - 1] > 1 && nums[k] < 100) gaps.push(`${nums[k - 1]}→${nums[k]}`);
      if (gaps.length)
        issues.push({
          code: p || "top",
          problem: `numbering gaps ${gaps.join(", ")}: confirm intentional or reserve numbers`,
        });
    }
    const rank = { permanent: 99, "7y": 7, "5y": 5, "1y": 1 },
      kids = i.scheme.filter((s) => s.code.includes("/"));
    kids.forEach((s) => {
      const par = i.scheme.find((x) => x.code === s.code.split("/").slice(0, -1).join("/"));
      if (
        par &&
        (rank[s.retention] ?? 0) > (rank[par.retention] ?? 0) &&
        par.retention !== "permanent"
      )
        issues.push({
          code: s.code,
          problem: `retention ${s.retention} is longer than parent ${par.retention}`,
        });
    });
    const leaves = i.scheme.filter((s) => !i.scheme.some((x) => x.code.startsWith(s.code + "/"))),
      tokens = (t) => new Set(t.toLowerCase().match(/[a-z]+/g) || []),
      assigned = i.documents.map((d) => {
        const dt = tokens(d.text),
          sc = leaves
            .map((l) => ({
              l,
              n: [...tokens(l.title)].filter(
                (w) =>
                  dt.has(w) ||
                  dt.has(w.replace(/s$/, "")) ||
                  [...dt].some((x) => x.startsWith(w.slice(0, 5)) && w.length > 4),
              ).length,
            }))
            .sort((a, b) => b.n - a.n);
        return {
          doc: d.id,
          suggested: sc[0].n ? `${sc[0].l.code} ${sc[0].l.title}` : null,
          retention: sc[0].n ? sc[0].l.retention : null,
          confidence: sc[0].n ? "keyword match" : "no match: classify manually",
        };
      });
    return { entries: i.scheme.length, issues, valid: !issues.length, classification: assigned };
  },
});
