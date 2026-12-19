// B2 ROOT-026 — which roles may open which class of business record. Pure; the service logs and enforces it.
export type BusinessRecordDomain =
  | "hr_personnel"
  | "hr_contract"
  | "hr_grievance"
  | "hr_recruitment"
  | "hr_leave_all"
  | "hr_appraisal_all"
  | "board_papers"
  | "governance_registers"
  | "coi_declarations"
  | "security_exceptions";

export const DOMAIN_ROLES: Record<BusinessRecordDomain, readonly string[]> = {
  hr_personnel: ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
  hr_contract: ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
  hr_grievance: ["HR_OFFICER", "PRINCIPAL", "SUPER_ADMIN"],
  hr_recruitment: ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "DEPARTMENT_HEAD", "SUPER_ADMIN"],
  hr_leave_all: ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
  hr_appraisal_all: ["HR_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
  board_papers: ["BOARD_MEMBER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
  // B4: the B3 registers (institutional reports, policy reviews, regulatory deadlines, performance targets) are written and read by QA,
  // registrar, HR and admissions as well as the executive. They used the board_papers gate, which refused every one of those roles.
  governance_registers: [
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "SUPER_ADMIN",
    "BOARD_MEMBER",
    "QA_OFFICER",
    "AUDITOR",
    "REGISTRAR",
    "HR_OFFICER",
    "ADMISSIONS_OFFICER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "ICT_ADMIN",
    "FINANCE_OFFICER",
    "ACCOUNTANT",
    "EXAMINATION_OFFICER",
    "LIBRARIAN",
    "COUNSELLOR",
    "CAREER_OFFICER",
    "ATTACHMENT_OFFICER",
    "TRAINER",
  ],
  coi_declarations: ["BOARD_MEMBER", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
  security_exceptions: ["ICT_ADMIN", "PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
};

/** Domains where the record's own subject may always read their own record. */
export const OWNER_MAY_READ: readonly BusinessRecordDomain[] = [
  "hr_personnel",
  "hr_contract",
  "hr_grievance",
];

export type GateInput = {
  domain: BusinessRecordDomain;
  role: string;
  actorId: string;
  subjectUserId?: string | null;
  write?: boolean;
};
export type GateVerdict = { allowed: boolean; reason: string };

export function evaluateGate(i: GateInput): GateVerdict {
  const roles = DOMAIN_ROLES[i.domain];
  if (roles.includes(i.role)) return { allowed: true, reason: "role" };
  if (
    !i.write &&
    OWNER_MAY_READ.includes(i.domain) &&
    i.subjectUserId &&
    i.subjectUserId === i.actorId
  )
    return { allowed: true, reason: "owner" };
  return {
    allowed: false,
    reason: i.write
      ? "Your role may not change these records."
      : "Your role may not open these records.",
  };
}

export const domainLabel = (d: BusinessRecordDomain) => d.replace(/_/g, " ");
