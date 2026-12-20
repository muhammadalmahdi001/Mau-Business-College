import { defineService, ensure } from "../../core/service";
import type { Portfolio } from "../../core/types";
export interface Template {
  id: string;
  version: string;
  status: "draft" | "published" | "retired";
  programmeId: string;
  qualificationId: string;
  curriculumVersion: string;
  unitIds: string[];
  sections: Array<{ key: string; title: string; mandatory: boolean }>;
}
export interface In {
  template: Template;
  portfolioId: string;
  learner: { id: string; registrationNo: string };
  level?: string;
}
export default defineService<
  In,
  {
    portfolio: Portfolio;
    sections: Array<{ key: string; title: string; mandatory: boolean; filled: boolean }>;
  }
>(
  {
    code: "POE-CORE-008",
    name: "Support portfolio creation from approved programme templates",
    roles: ["student", "trainer", "programme_coordinator", "registrar"],
  },
  (i, ctx) => {
    ensure(
      i.template.status === "published",
      "only published templates can instantiate portfolios",
    );
    ensure(i.template.unitIds.length > 0, "template has no units of competency");
    ensure(i.learner.id && i.learner.registrationNo, "learner identity incomplete");
    return {
      portfolio: {
        id: i.portfolioId,
        learnerId: i.learner.id,
        registrationNo: i.learner.registrationNo,
        programmeId: i.template.programmeId,
        qualificationId: i.template.qualificationId,
        level: i.level,
        curriculumVersion: i.template.curriculumVersion,
        state: "draft",
        unitIds: [...i.template.unitIds],
        templateId: i.template.id,
        templateVersion: i.template.version,
        createdAt: ctx.now().toISOString(),
      },
      sections: i.template.sections.map((s) => ({ ...s, filled: false })),
    };
  },
);
