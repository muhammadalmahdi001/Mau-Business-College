import { defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { EvidenceDoc, PersonDoc, PortfolioDoc, StaffDoc } from "../../runtime/domain";
export interface SubmitterRecord {
  evidenceId: string;
  submitterId: string;
  submitterName: string;
  submitterKind: "learner" | "staff" | "external";
  relationship: "self" | "trainer" | "workplace_supervisor" | "employer" | "assessor" | "other";
  onBehalfOf: string | null;
  identityBasis: "directory" | "declared_external";
  organisation?: string;
  recordedAt: string;
}
/** Records who submitted an item and the identity it applies to. The submitter comes from the authenticated actor and the directory (never from the form); a submission made for a learner by anyone else needs the relationship and, for external people, their organisation; the learner on the portfolio is recorded separately so "submitted by" and "evidence about" cannot be confused. */
export default defineService<
  { evidenceId: string; relationship?: SubmitterRecord["relationship"]; organisation?: string },
  { record: SubmitterRecord; warnings: string[] }
>(
  {
    code: "POE-EVID-044",
    name: "Record the submitter and applicable identity",
    roles: [
      "student",
      "trainer",
      "attachment_supervisor",
      "employer_rep",
      "internal_assessor",
      "programme_coordinator",
      "system_admin",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const e = rt.store.get<EvidenceDoc & { submitter?: SubmitterRecord }>(C.evidence, i.evidenceId);
    if (!e) throw notFound("evidence not found");
    const p = rt.store.get<PortfolioDoc>(C.portfolio, e.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const me = ctx.actor.id;
    const self = me === p.learnerId;
    const staff = rt.store.get<StaffDoc>(C.staff, me);
    const person = rt.store.get<PersonDoc>(C.person, me);
    const warnings: string[] = [];
    if (
      !self &&
      !staff &&
      !ctx.actor.roles.some((r) =>
        ["attachment_supervisor", "employer_rep", "system_admin"].includes(r),
      )
    )
      throw forbidden(
        "only the learner or authorised staff and workplace supervisors submit evidence",
      );
    const kind: SubmitterRecord["submitterKind"] = self ? "learner" : staff ? "staff" : "external";
    const rel = self
      ? "self"
      : (i.relationship ??
        (ctx.actor.roles.includes("trainer")
          ? "trainer"
          : ctx.actor.roles.includes("attachment_supervisor")
            ? "workplace_supervisor"
            : ctx.actor.roles.includes("employer_rep")
              ? "employer"
              : ctx.actor.roles.includes("internal_assessor")
                ? "assessor"
                : "other"));
    if (!self) {
      ensure(
        !!i.relationship || rel !== "other",
        "say how you are related to this learner (trainer, workplace supervisor, employer…)",
      );
      if (kind === "external")
        ensure(!!i.organisation?.trim(), "external submitters must give their organisation");
      if (kind === "staff" && !staff!.active)
        warnings.push("this staff account is marked inactive in the directory");
      if (rel === "trainer" && p.trainerId && p.trainerId !== me)
        warnings.push("you are not the trainer recorded for this portfolio");
    }
    if (e.submitter && e.submitter.submitterId !== me)
      warnings.push(`already recorded as submitted by ${e.submitter.submitterName}`);
    const rec: SubmitterRecord = {
      evidenceId: e.id,
      submitterId: me,
      submitterName: staff?.name ?? person?.name ?? (self ? "learner" : me),
      submitterKind: kind,
      relationship: rel,
      onBehalfOf: self ? null : p.learnerId,
      identityBasis: staff || person ? "directory" : "declared_external",
      organisation: i.organisation?.trim(),
      recordedAt: ctx.now().toISOString(),
    };
    if (!e.submitter) {
      rt.store.put(C.evidence, e.id, { ...e, submitter: rec });
      rt.audit({
        actor: me,
        action: "evidence.submitter_recorded",
        entity: "evidence",
        entityId: e.id,
        data: { kind, relationship: rel },
      });
    }
    return { record: e.submitter ?? rec, warnings };
  },
);
