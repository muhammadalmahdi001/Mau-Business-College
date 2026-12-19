import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "EVL-020",
  lab: "EVLAB",
  title: "Unit coverage & traceability report (honest)",
  summary:
    "Given a unit inventory and a unit→outcome→feature mapping, verifies every mapped feature really exists in the registry and reports fully covered / partial / missing outcomes and physical-equipment gaps. Sample data is NOT the official CDACC inventory.",
  actor: "trainer",
  stateful: true,
  fields: [
    f("inventory", "json", [
      {
        unit: "SAMPLE-U1",
        title: "SAMPLE: Subnetting",
        outcomes: ["O1 compute subnets", "O2 design VLSM plan"],
      },
      {
        unit: "SAMPLE-U2",
        title: "SAMPLE: Cable installation",
        outcomes: ["O1 test a cable", "O2 terminate RJ45 (physical)"],
      },
      { unit: "SAMPLE-U3", title: "SAMPLE: Not started", outcomes: ["O1 something unmapped"] },
    ]),
    f("mapping", "json", [
      {
        unit: "SAMPLE-U1",
        outcome: "O1 compute subnets",
        features: ["IPL-003"],
        assessmentRoute: "automated + trainer review",
      },
      { unit: "SAMPLE-U1", outcome: "O2 design VLSM plan", features: ["IPL-015", "IPL-999"] },
      { unit: "SAMPLE-U2", outcome: "O1 test a cable", features: ["IPL-025"] },
      { unit: "SAMPLE-U2", outcome: "O2 terminate RJ45 (physical)", features: [], physical: true },
    ]),
  ],
  run(i, ctx) {
    forbid(["trainer", "admin"].includes(ctx.user.role), "Trainer/admin only");
    const reg = ctx.registry;
    const units = i.inventory.map((u) => {
        const outs = u.outcomes.map((o) => {
          const m = i.mapping.find((x) => x.unit === u.unit && x.outcome === o);
          if (!m) return { outcome: o, status: "MISSING", detail: "No mapped feature" };
          if (m.physical)
            return {
              outcome: o,
              status: "PHYSICAL_REQUIRED",
              detail: "Needs equipment/workplace observation: not resolved by simulation",
            };
          const bad = (m.features || []).filter((f) => !reg.has(f)),
            ok = (m.features || []).filter((f) => reg.has(f));
          if (!ok.length)
            return {
              outcome: o,
              status: "MISSING",
              detail: bad.length
                ? `Mapped features not in registry: ${bad.join(", ")}`
                : "No mapped feature",
            };
          return {
            outcome: o,
            status: bad.length ? "PARTIAL" : "DIGITALLY_SUPPORTED",
            features: ok,
            brokenMappings: bad,
            route: m.assessmentRoute || "trainer review required",
          };
        });
        const dig = outs.filter((x) => x.status === "DIGITALLY_SUPPORTED").length;
        return {
          unit: u.unit,
          title: u.title,
          outcomes: outs,
          coveragePct: round((dig / outs.length) * 100, 0),
          unitStatus:
            dig === outs.length
              ? "FULLY_DIGITALLY_SUPPORTED"
              : outs.some((x) => x.status === "PHYSICAL_REQUIRED") &&
                  dig + outs.filter((x) => x.status === "PHYSICAL_REQUIRED").length === outs.length
                ? "DIGITAL_PLUS_PHYSICAL_PENDING"
                : dig
                  ? "PARTIAL"
                  : "NOT_COVERED",
        };
      }),
      all = units.flatMap((u) => u.outcomes);
    return {
      units,
      totals: {
        outcomes: all.length,
        digitallySupported: all.filter((x) => x.status === "DIGITALLY_SUPPORTED").length,
        partial: all.filter((x) => x.status === "PARTIAL").length,
        missing: all.filter((x) => x.status === "MISSING").length,
        physicalRequired: all.filter((x) => x.status === "PHYSICAL_REQUIRED").length,
      },
      honestCoveragePct: round(
        (all.filter((x) => x.status === "DIGITALLY_SUPPORTED").length / all.length) * 100,
        1,
      ),
      warning:
        "Coverage reflects mapping + existence of features only; it is not evidence of CDACC compliance or accreditation.",
    };
  },
});
