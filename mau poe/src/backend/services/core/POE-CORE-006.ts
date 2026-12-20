import { defineService } from "../../core/service";
import { Problems } from "../../core/validate";
export default defineService<
  {
    qualification: { id: string; level: string };
    claimedLevel: string;
    curriculum: {
      qualificationId: string;
      version: string;
      status: "draft" | "approved" | "retired";
      effectiveFrom: string;
      effectiveTo?: string;
    };
    openedOn: string;
  },
  { valid: boolean; problems: string[] }
>(
  {
    code: "POE-CORE-006",
    name: "Associate portfolios with qualification level and curriculum version",
    roles: ["programme_coordinator", "registrar", "institution_admin", "trainer"],
  },
  ({ qualification: q, claimedLevel, curriculum: c, openedOn }) => {
    const p = new Problems();
    p.check(
      q.level === claimedLevel,
      `level ${claimedLevel} does not match qualification level ${q.level}`,
    );
    p.check(c.qualificationId === q.id, "curriculum belongs to a different qualification");
    p.check(c.status === "approved", `curriculum version is ${c.status}, not approved`);
    p.check(openedOn >= c.effectiveFrom, "portfolio opened before curriculum version took effect");
    p.check(
      !c.effectiveTo || openedOn <= c.effectiveTo,
      "curriculum version had already ended when portfolio was opened",
    );
    return { valid: p.ok, problems: p.list };
  },
);
