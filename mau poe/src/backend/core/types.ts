export type Role =
  | "student"
  | "trainer"
  | "internal_assessor"
  | "internal_verifier"
  | "external_assessor"
  | "external_verifier"
  | "centre_manager"
  | "programme_coordinator"
  | "attachment_supervisor"
  | "employer_rep"
  | "rpl_assessor"
  | "qa_officer"
  | "registrar"
  | "institution_admin"
  | "system_admin"
  | "auditor";

export const ALL_ROLES: Role[] = [
  "student",
  "trainer",
  "internal_assessor",
  "internal_verifier",
  "external_assessor",
  "external_verifier",
  "centre_manager",
  "programme_coordinator",
  "attachment_supervisor",
  "employer_rep",
  "rpl_assessor",
  "qa_officer",
  "registrar",
  "institution_admin",
  "system_admin",
  "auditor",
];
export const STAFF: Role[] = [
  "trainer",
  "internal_assessor",
  "internal_verifier",
  "programme_coordinator",
  "centre_manager",
  "qa_officer",
  "registrar",
  "institution_admin",
  "system_admin",
];
export const ASSESSORS: Role[] = ["internal_assessor", "rpl_assessor", "external_assessor"];
export const VERIFIERS: Role[] = ["internal_verifier", "external_verifier"];
export const ADMINS: Role[] = ["institution_admin", "system_admin"];

export interface Actor {
  id: string;
  roles: Role[];
}
import type { Runtime } from "../runtime/types";
/** `rt` is present only when the subsystem runs with its own runtime (standalone server, workers, tests). Stateless services never touch it. */
export interface Ctx {
  actor: Actor;
  now: () => Date;
  rand?: (n: number) => Uint8Array;
  rt?: Runtime;
}
export interface ServiceMeta {
  code: string;
  name: string;
  roles: Role[] | "any";
  covers?: string[];
}
export interface PoeService<I = any, O = any> {
  meta: ServiceMeta;
  execute(input: I, ctx: Ctx): O;
}

export type PortfolioState =
  | "draft"
  | "active"
  | "submitted"
  | "under_review"
  | "returned"
  | "verified"
  | "archived"
  | "withdrawn";
export type EvidenceStatus =
  | "draft"
  | "staged"
  | "submitted"
  | "accepted"
  | "returned"
  | "rejected"
  | "withdrawn"
  | "superseded"
  | "expired";
export type EvidenceSource =
  | "learner"
  | "trainer"
  | "assessor"
  | "supervisor"
  | "third_party"
  | "vbl"
  | "system";

export interface Unit {
  id: string;
  code: string;
  required: boolean;
  clusterId?: string;
}
export interface Criterion {
  id: string;
  unitId: string;
  code: string;
  required: boolean;
  weight?: number;
}
export interface Evidence {
  id: string;
  portfolioId: string;
  learnerId: string;
  title: string;
  kind: string;
  mime: string;
  sizeBytes: number;
  sha256: string;
  collectedAt: string;
  submittedAt?: string;
  status: EvidenceStatus;
  source: EvidenceSource;
  simulated?: boolean;
  tags: string[];
  criterionIds: string[];
  version: number;
  validUntil?: string;
  individual?: boolean;
  contributionStatement?: string;
  altText?: string;
}
export interface Portfolio {
  id: string;
  learnerId: string;
  registrationNo: string;
  programmeId: string;
  qualificationId: string;
  level?: string;
  curriculumVersion: string;
  state: PortfolioState;
  unitIds: string[];
  templateId?: string;
  templateVersion?: string;
  createdAt: string;
  assessorId?: string;
}
export interface Decision {
  id: string;
  portfolioId: string;
  unitId?: string;
  criterionId?: string;
  outcome: string;
  decidedBy: string;
  decidedAt: string;
  toolId?: string;
  toolVersion?: string;
  rationale?: string;
  evidenceIds: string[];
  status: "recommended" | "final" | "corrected";
}
