import { defineService, ensure } from "../../core/service";
export default defineService<
  {
    evidenceId: string;
    submitterId: string;
    ownerId: string;
    delegateOf?: string;
    identityMethod: "session" | "mfa" | "supervisor_attested";
  },
  {
    record: {
      evidenceId: string;
      submittedAt: string;
      submitterId: string;
      onBehalfOf?: string;
      identityMethod: string;
    };
  }
>(
  {
    code: "POE-EVID-043",
    name: "Record evidence submission timestamps",
    roles: "any",
    covers: ["POE-EVID-044"],
  },
  (i, ctx) => {
    ensure(i.submitterId === ctx.actor.id, "submitter must be the authenticated actor");
    ensure(
      i.submitterId === i.ownerId || i.delegateOf === i.ownerId,
      "only the owner or an authorised delegate may submit",
    );
    return {
      record: {
        evidenceId: i.evidenceId,
        submittedAt: ctx.now().toISOString(),
        submitterId: i.submitterId,
        onBehalfOf: i.submitterId === i.ownerId ? undefined : i.ownerId,
        identityMethod: i.identityMethod,
      },
    };
  },
);
