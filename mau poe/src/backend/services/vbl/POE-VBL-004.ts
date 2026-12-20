import { defineService } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface SimulatedDocument {
  id: string;
  docType: string;
  docNumber: string;
  learnerId: string;
  createdAt: string;
  contentSha256: string;
  simulated: boolean;
  fields: Record<string, string | number>;
}
export interface DocLinkOutput {
  linkable: boolean;
  problems: string[];
  evidenceKind: "simulated_business_document";
  criteriaSuggested: string[];
  sourceKey: string;
}

/** Links a business document generated in the Virtual Business Lab to a learner's evidence: it must be the learner's, approved for its type, correctly numbered and unchanged. */
export default defineService<
  {
    doc: SimulatedDocument;
    expectedLearnerId: string;
    approvedTypes: Array<{
      docType: string;
      numberPattern: string;
      requiredFields: string[];
      criterionIds: string[];
    }>;
    recomputedSha256?: string;
  },
  DocLinkOutput
>(
  {
    code: "POE-VBL-004",
    name: "Link simulated business documents to learner evidence",
    roles: ["trainer", "internal_assessor", "student", "system_admin"],
  },
  ({ doc, expectedLearnerId, approvedTypes, recomputedSha256 }) => {
    const problems: string[] = [];
    const t = approvedTypes.find((a) => a.docType === doc.docType);
    if (!doc.simulated) problems.push("the document is not marked as simulated");
    if (doc.learnerId !== expectedLearnerId)
      problems.push("the document belongs to a different learner");
    if (!t) problems.push(`document type '${doc.docType}' is not approved as evidence`);
    else {
      if (!new RegExp(t.numberPattern).test(doc.docNumber))
        problems.push(
          `document number '${doc.docNumber}' does not match the pattern for ${doc.docType}`,
        );
      t.requiredFields
        .filter((f) => doc.fields[f] === undefined || String(doc.fields[f]).trim() === "")
        .forEach((f) => problems.push(`required field '${f}' is empty`));
    }
    if (recomputedSha256 !== undefined && recomputedSha256 !== doc.contentSha256)
      problems.push("the document content has changed since it was generated");
    return {
      linkable: problems.length === 0,
      problems,
      evidenceKind: "simulated_business_document",
      criteriaSuggested: problems.length === 0 && t ? t.criterionIds : [],
      sourceKey: sha256Hex(`vbl|${doc.id}|${doc.learnerId}`).slice(0, 20),
    };
  },
);
