import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, VErr } from "../../core/util.mjs";
import crypto from "node:crypto";
export default svc({
  id: "CYB-024",
  lab: "CYBLAB",
  title: "Evidence chain-of-custody ledger",
  summary:
    "Builds a hash-chained custody record for an evidence item and verifies one supplied by a student: continuity of holders, time order, missing fields and tampering position.",
  fields: [
    f("evidenceHash", "text", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"),
    f("entries", "json", [
      {
        t: "2026-10-24T08:00:00Z",
        from: "Collector: A. Wanjiru",
        to: "Evidence locker 3",
        action: "Seized laptop imaged",
        signed: true,
      },
      {
        t: "2026-10-24T09:10:00Z",
        from: "Evidence locker 3",
        to: "Analyst: B. Otieno",
        action: "Checked out for analysis",
        signed: true,
      },
      {
        t: "2026-10-24T08:30:00Z",
        from: "Analyst: C. Mutua",
        to: "Lab",
        action: "Transferred",
        signed: false,
      },
    ]),
    f("suppliedHashes", "json", []),
  ],
  run(i) {
    const issues = [],
      chain = [];
    let prev = sha("GENESIS:" + i.evidenceHash);
    i.entries.forEach((e, k) => {
      for (const fld of ["t", "from", "to", "action"])
        if (!e[fld]) issues.push({ entry: k + 1, issue: `missing ${fld}` });
      if (!e.signed) issues.push({ entry: k + 1, issue: "transfer not signed by receiving party" });
      if (k > 0) {
        if (Date.parse(e.t) < Date.parse(i.entries[k - 1].t))
          issues.push({ entry: k + 1, issue: "timestamp earlier than previous entry" });
        if (e.from !== i.entries[k - 1].to)
          issues.push({
            entry: k + 1,
            issue: `custody gap: previous holder was "${i.entries[k - 1].to}" but this entry says "${e.from}"`,
          });
      }
      prev = sha(prev + JSON.stringify([e.t, e.from, e.to, e.action, !!e.signed]));
      chain.push(prev);
    });
    const tamper = (i.suppliedHashes || []).length
      ? chain.findIndex((h, k) => i.suppliedHashes[k] !== h)
      : -1;
    return {
      computedHashes: chain,
      custodyIntact: issues.length === 0,
      issues,
      tamperDetectedAtEntry: tamper >= 0 ? tamper + 1 : null,
      admissibilityNote: issues.length
        ? "Gaps or unsigned transfers weaken the evidence; document and explain them."
        : "Continuous, signed, time-ordered custody.",
    };
  },
});
