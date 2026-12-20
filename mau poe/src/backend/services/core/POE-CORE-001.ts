import { conflict, defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";
import type { Portfolio } from "../../core/types";

export interface CreatePortfolioInput {
  learner: {
    id: string;
    registrationNo: string;
    enrolmentStatus: "enrolled" | "deferred" | "withdrawn" | "graduated";
  };
  programme: {
    id: string;
    qualificationId: string;
    level?: string;
    curriculumVersion: string;
    unitIds: string[];
    active: boolean;
    allowMultiplePortfolios?: boolean;
  };
  existing: Array<{ id: string; learnerId: string; programmeId: string; state: string }>;
  templateId?: string;
  templateVersion?: string;
}
export interface CreatePortfolioOutput {
  portfolio: Portfolio;
  sequenceForProgramme: number;
  warnings: string[];
}

const CLOSED = new Set(["archived", "withdrawn"]);

/** Builds a new draft portfolio for a learner on a programme, refusing duplicates and ineligible enrolments. */
export default defineService<CreatePortfolioInput, CreatePortfolioOutput>(
  {
    code: "POE-CORE-001",
    name: "Create a portfolio for each learner and applicable programme",
    roles: ["programme_coordinator", "registrar", "institution_admin"],
  },
  ({ learner, programme, existing, templateId, templateVersion }, ctx) => {
    ensure(
      learner.enrolmentStatus === "enrolled",
      `learner enrolment status is '${learner.enrolmentStatus}'; only enrolled learners get a portfolio`,
    );
    ensure(programme.active, "programme is not active");
    ensure(
      programme.unitIds.length > 0,
      "programme has no competency units to build a portfolio around",
    );
    ensure(
      new Set(programme.unitIds).size === programme.unitIds.length,
      "programme lists a unit more than once",
    );
    ensure(
      /^[A-Za-z0-9/._-]{3,40}$/.test(learner.registrationNo),
      "registration number has an invalid format",
    );
    if (templateVersion) ensure(!!templateId, "a template version was given without a template");

    const mine = existing.filter(
      (p) => p.learnerId === learner.id && p.programmeId === programme.id,
    );
    const open = mine.filter((p) => !CLOSED.has(p.state));
    const warnings: string[] = [];
    if (open.length > 0 && !programme.allowMultiplePortfolios)
      throw conflict(`learner already has an open portfolio (${open[0].id}) for this programme`);
    if (open.length > 0)
      warnings.push(
        "learner already has an open portfolio for this programme; multiple portfolios are allowed by programme rules",
      );
    if (!programme.level)
      warnings.push("programme level not supplied; level-specific rules cannot be applied");

    const sequenceForProgramme = mine.length + 1;
    const year = ctx.now().getUTCFullYear();
    const tag = sha256Hex(`${learner.id}|${programme.id}|${sequenceForProgramme}`)
      .slice(0, 8)
      .toUpperCase();
    const portfolio: Portfolio = {
      id: `POE-${year}-${tag}`,
      learnerId: learner.id,
      registrationNo: learner.registrationNo.toUpperCase(),
      programmeId: programme.id,
      qualificationId: programme.qualificationId,
      level: programme.level,
      curriculumVersion: programme.curriculumVersion,
      state: "draft",
      unitIds: [...programme.unitIds],
      templateId,
      templateVersion,
      createdAt: ctx.now().toISOString(),
    };
    return { portfolio, sequenceForProgramme, warnings };
  },
);
