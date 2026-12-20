import { defineService, ensure } from "../../core/service";

export interface ProgrammeRegistryRow {
  programmeId: string;
  qualificationId: string;
  curriculumVersions: string[];
  validFrom: string;
  validTo?: string;
}
export interface AssociateInput {
  portfolio: {
    id: string;
    state: string;
    programmeId: string;
    qualificationId: string;
    curriculumVersion: string;
  };
  target: { programmeId: string; qualificationId: string; curriculumVersion: string };
  registry: ProgrammeRegistryRow[];
  asOf: string;
  reason?: string;
}
export interface AssociateOutput {
  allowed: boolean;
  problems: string[];
  changes: Array<{ field: string; from: string; to: string }>;
  requiresReason: boolean;
}

const LOCKED = new Set(["submitted", "under_review", "verified", "archived", "withdrawn"]);

/** Checks that a portfolio's programme/qualification/curriculum association is registered, current and not locked. */
export default defineService<AssociateInput, AssociateOutput>(
  {
    code: "POE-CORE-005",
    name: "Associate portfolios with programme and qualification identifiers",
    roles: ["programme_coordinator", "registrar", "institution_admin"],
  },
  ({ portfolio, target, registry, asOf, reason }) => {
    ensure(!isNaN(Date.parse(asOf)), "asOf must be a valid date");
    const problems: string[] = [];
    const row = registry.find(
      (r) => r.programmeId === target.programmeId && r.qualificationId === target.qualificationId,
    );
    if (!row) problems.push("programme and qualification are not registered together");
    else {
      if (!row.curriculumVersions.includes(target.curriculumVersion))
        problems.push(
          `curriculum version ${target.curriculumVersion} is not registered for this programme`,
        );
      if (Date.parse(asOf) < Date.parse(row.validFrom))
        problems.push("registration is not yet in force");
      if (row.validTo && Date.parse(asOf) > Date.parse(row.validTo))
        problems.push("registration has expired");
    }
    const changes: AssociateOutput["changes"] = [];
    (["programmeId", "qualificationId", "curriculumVersion"] as const).forEach((f) => {
      if (portfolio[f] !== target[f]) changes.push({ field: f, from: portfolio[f], to: target[f] });
    });
    if (changes.length && LOCKED.has(portfolio.state))
      problems.push(`portfolio is ${portfolio.state}; its associations can no longer be changed`);
    const requiresReason = changes.length > 0 && portfolio.state !== "draft";
    if (requiresReason && (reason ?? "").trim().length < 15)
      problems.push(
        "changing associations after the draft stage needs a reason of at least 15 characters",
      );
    return { allowed: problems.length === 0, problems, changes, requiresReason };
  },
);
