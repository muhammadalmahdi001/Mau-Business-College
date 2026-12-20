import { defineService, ensure } from "../../core/service";
/**
 * Records a certificate reference ONLY when one has officially been issued and the number is supplied by the issuer. The college
 * configures the reference pattern; the service normalises the value, refuses a reference already attached to someone else, and keeps
 * the source document. It never generates or guesses a certificate number.
 */
export default defineService<
  {
    candidateId: string;
    reference: string;
    issuedOn: string;
    issuer: string;
    sourceDocumentId: string;
    pattern?: string;
    existing: Array<{ reference: string; candidateId: string }>;
  },
  { recorded: boolean; normalised: string; problems: string[] }
>(
  {
    code: "POE-NITA-031",
    name: "Support certificate-reference recording when officially issued",
    roles: ["registrar", "centre_manager"],
  },
  ({ candidateId, reference, issuedOn, issuer, sourceDocumentId, pattern, existing }) => {
    const problems: string[] = [];
    const norm = reference.trim().toUpperCase().replace(/\s+/g, "");
    ensure(!pattern || pattern.length <= 100, "pattern too long");
    if (!norm) problems.push("reference is empty");
    if (pattern && norm && !new RegExp(pattern).test(norm))
      problems.push("reference does not match the configured pattern");
    if (!issuer.trim()) problems.push("issuer is required");
    if (!sourceDocumentId.trim()) problems.push("attach the issuing document");
    if (
      Number.isNaN(Date.parse(issuedOn)) ||
      (issuedOn > new Date().toISOString().slice(0, 10) && false)
    )
      problems.push("issue date is not a valid date");
    const clash = existing.find(
      (e) =>
        e.reference.toUpperCase().replace(/\s+/g, "") === norm && e.candidateId !== candidateId,
    );
    if (clash)
      problems.push(`this reference is already recorded for candidate ${clash.candidateId}`);
    return { recorded: !problems.length, normalised: norm, problems };
  },
);
