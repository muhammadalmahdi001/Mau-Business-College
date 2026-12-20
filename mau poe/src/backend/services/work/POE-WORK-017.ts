import { defineService, forbidden, ensure } from "../../core/service";
export default defineService<
  {
    signOff: { learnerId: string; unitCode: string; criterionIds: string[]; statement: string };
    assessor: {
      id: string;
      status: string;
      unitCodes: string[];
      authorisedFrom: string;
      authorisedTo?: string;
    };
    evidenceAccepted: string[];
    supervisorConfirmationIds: string[];
  },
  {
    signOff: {
      learnerId: string;
      unitCode: string;
      criterionIds: string[];
      assessorId: string;
      at: string;
      basis: { evidence: number; supervisorConfirmations: number };
    };
  }
>(
  {
    code: "POE-WORK-017",
    name: "Support competency sign-offs by authorised assessors",
    roles: ["internal_assessor", "rpl_assessor", "external_assessor"],
  },
  ({ signOff: s, assessor: a, evidenceAccepted, supervisorConfirmationIds }, ctx) => {
    if (ctx.actor.id !== a.id) throw forbidden("sign-off must be made personally by the assessor");
    const today = ctx.now().toISOString().slice(0, 10);
    ensure(
      a.status === "active" &&
        a.unitCodes.includes(s.unitCode) &&
        a.authorisedFrom <= today &&
        (!a.authorisedTo || a.authorisedTo >= today),
      "assessor not currently authorised for this unit",
    );
    ensure(a.id !== s.learnerId, "assessor cannot sign off their own competence");
    ensure(evidenceAccepted.length > 0, "sign-off requires accepted evidence");
    ensure(
      supervisorConfirmationIds.length > 0,
      "workplace sign-off requires at least one supervisor confirmation",
    );
    ensure(s.statement.trim().length >= 20, "sign-off statement required");
    return {
      signOff: {
        learnerId: s.learnerId,
        unitCode: s.unitCode,
        criterionIds: s.criterionIds,
        assessorId: a.id,
        at: ctx.now().toISOString(),
        basis: {
          evidence: evidenceAccepted.length,
          supervisorConfirmations: supervisorConfirmationIds.length,
        },
      },
    };
  },
);
