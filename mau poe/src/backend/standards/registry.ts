/** Standards registry data model (spec section 3). Entries are data, never code: no regulatory content is hard-coded or invented in Batch 1. */
export type Authority = "TVET_CDACC" | "TVETA" | "NITA" | "KNQA" | "INSTITUTIONAL" | "OTHER";
export type Obligation = "mandatory" | "institutional_policy" | "recommended" | "optional";
export interface StandardEntry {
  id: string;
  authority: Authority;
  documentTitle: string;
  version: string;
  sourceReference: string; // official source citation/URL, supplied by a human
  effectiveDate: string;
  publicationDate?: string;
  jurisdiction: string;
  qualificationScope: string;
  requirementId: string;
  obligation: Obligation;
  implementationMapping: string[]; // POE-* codes
  verificationStatus: "unverified" | "verified" | "disputed";
  lastReviewedOn: string | null;
  reviewer: string | null;
  supersededBy?: string | null;
}
export const MANDATORY_FIELDS = [
  "id",
  "authority",
  "documentTitle",
  "version",
  "sourceReference",
  "effectiveDate",
  "jurisdiction",
  "qualificationScope",
  "requirementId",
  "obligation",
] as const;
