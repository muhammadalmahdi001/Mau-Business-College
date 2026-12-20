import { defineService, ensure } from "../../core/service";
export interface In {
  title: string;
  description: string;
  custodian?: string;
  location?: string;
  heldSince?: string;
  photographRefs?: string[];
  criterionIds: string[];
}
/** Physical artefacts (POE-EVID-007) with secure-custody details (POE-EVID-008). */
export default defineService<
  In,
  { record: In & { kind: "physical_artefact"; custodyComplete: boolean } }
>(
  {
    code: "POE-EVID-007",
    name: "Record physical artefacts that cannot be uploaded",
    roles: ["student", "trainer", "internal_assessor", "attachment_supervisor"],
    covers: ["POE-EVID-008"],
  },
  (i) => {
    ensure(
      i.title?.trim() && i.description?.trim().length >= 10,
      "title and a description of at least 10 characters are required",
    );
    ensure(i.criterionIds.length > 0, "map the artefact to at least one criterion");
    return {
      record: {
        ...i,
        kind: "physical_artefact",
        custodyComplete: !!(i.custodian && i.location && i.heldSince),
      },
    };
  },
);
