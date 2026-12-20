import { defineService, ensure } from "../../core/service";
import { isoOk } from "../../core/validate";

export type RelationshipKind =
  | "none"
  | "family"
  | "friend"
  | "employer"
  | "business"
  | "financial"
  | "tutor"
  | "other";
export interface ConflictDeclaration {
  assessorId: string;
  declaredOn: string;
  validUntil: string;
  signed: boolean;
  relationships: Array<{ learnerId: string; kind: RelationshipKind; detail?: string }>;
}
export interface ConflictOutput {
  valid: boolean;
  problems: string[];
  mustRecuse: string[];
  undeclared: string[];
  expired: boolean;
}

/** Evaluates an assessor's conflict-of-interest declaration against the learners they are assigned; any declared relationship means recusal. */
export default defineService<
  { declaration: ConflictDeclaration; assignedLearnerIds: string[]; asOf: string },
  ConflictOutput
>(
  {
    code: "POE-ASSR-026",
    name: "Support conflict-of-interest declarations",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "external_assessor",
      "internal_verifier",
      "programme_coordinator",
    ],
  },
  ({ declaration, assignedLearnerIds, asOf }) => {
    ensure(
      isoOk(asOf) && isoOk(declaration.declaredOn) && isoOk(declaration.validUntil),
      "dates must be valid",
    );
    const problems: string[] = [];
    if (!declaration.signed) problems.push("the declaration is not signed");
    const expired = Date.parse(asOf) > Date.parse(declaration.validUntil);
    if (expired) problems.push("the declaration has expired");
    if (Date.parse(declaration.validUntil) < Date.parse(declaration.declaredOn))
      problems.push("valid-until is before the declaration date");
    const stated = new Map<string, { kind: RelationshipKind; detail?: string }>();
    for (const r of declaration.relationships) {
      if (stated.has(r.learnerId)) problems.push(`${r.learnerId}: declared twice`);
      stated.set(r.learnerId, r);
      if (r.kind !== "none" && (r.detail ?? "").trim().length < 10)
        problems.push(`${r.learnerId}: describe the ${r.kind} relationship (10+ characters)`);
    }
    const undeclared = assignedLearnerIds.filter((l) => !stated.has(l));
    if (undeclared.length)
      problems.push(`no declaration for assigned learner(s): ${undeclared.join(", ")}`);
    const mustRecuse = assignedLearnerIds.filter(
      (l) => stated.has(l) && stated.get(l)!.kind !== "none",
    );
    return { valid: problems.length === 0, problems, mustRecuse, undeclared, expired };
  },
);
