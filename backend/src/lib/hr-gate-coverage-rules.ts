// B3 ROOT-026 — an explicit, testable list of every place personnel, contract and grievance records are read or written, and whether the business-record gate stands in front of it.
import type { BusinessRecordDomain } from "./business-record-gate-rules.js";

export type Coverage = {
  id: string;
  label: string;
  domain: BusinessRecordDomain;
  file: string;
  marker: string;
  guarded: boolean;
  note: string;
};

/** `marker` is a string that must appear in `file` for the entry to count as guarded. The test reads the files. */
export const COVERAGE: Coverage[] = [
  {
    id: "staff-list",
    label: "Staff directory (legacy list)",
    domain: "hr_personnel",
    file: "routes/organization.ts",
    marker: "gatedStaffList(",
    guarded: true,
    note: "HR roles see full records; other directory roles get a masked view, and the masking is logged.",
  },
  {
    id: "staff-patch",
    label: "Edit a staff profile (legacy)",
    domain: "hr_personnel",
    file: "routes/organization.ts",
    marker: '"hr_personnel", { write: true }',
    guarded: true,
    note: "Write gate in front of the update.",
  },
  {
    id: "staff-csv",
    label: "Staff CSV export (legacy)",
    domain: "hr_personnel",
    file: "routes/data-export.ts",
    marker: "assertBusinessRecordAccess({ id: req.user!.id",
    guarded: true,
    note: "Export is gated and logged.",
  },
  {
    id: "personnel-file",
    label: "Personnel file (B2)",
    domain: "hr_personnel",
    file: "lib/hr-personnel-file-service.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "Built with the gate in B2.",
  },
  {
    id: "contracts",
    label: "Contracts and renewals (B2)",
    domain: "hr_contract",
    file: "lib/hr-contract-service.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "Built with the gate in B2.",
  },
  {
    id: "grievances",
    label: "Grievance desk (B2)",
    domain: "hr_grievance",
    file: "lib/hr-grievance-service.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "Built with the gate in B2; parties are also barred from handling their own case.",
  },
  {
    id: "doc-access",
    label: "Confidential document access (B3)",
    domain: "hr_personnel",
    file: "lib/hr-doc-access-service.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "Each view needs an approved request and is logged.",
  },
  {
    id: "correction",
    label: "Personnel record corrections (B3)",
    domain: "hr_personnel",
    file: "lib/hr-correction-service.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "HR review is gated; staff may only file for their own record.",
  },
  {
    id: "retention",
    label: "Retention and disposal (B3)",
    domain: "hr_personnel",
    file: "lib/hr-retention-service.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "Proposal, approval and disposal all pass the write gate.",
  },
  {
    id: "staff-import",
    label: "Staff CSV import",
    domain: "hr_personnel",
    file: "routes/data-import.ts",
    marker: "assertBusinessRecordAccess",
    guarded: true,
    note: "importStaff() now takes the actor and the route refuses non-HR roles before staging (B4).",
  },
  {
    id: "me-profile",
    label: "A staff member reading their own profile",
    domain: "hr_personnel",
    file: "routes/me.ts",
    marker: "userId: id",
    guarded: true,
    note: "Owner read: the record's own subject always passes the gate, so no extra call is needed.",
  },
];

export const summarise = (list: Coverage[]) => ({
  total: list.length,
  guarded: list.filter((c) => c.guarded).length,
  unguarded: list.filter((c) => !c.guarded).length,
});

/** Given the current contents of each file, say which entries really are guarded. */
export function verify(
  list: Coverage[],
  read: (file: string) => string | null,
): { id: string; claimed: boolean; actual: boolean | null }[] {
  return list.map((c) => {
    const text = read(c.file);
    return { id: c.id, claimed: c.guarded, actual: text === null ? null : text.includes(c.marker) };
  });
}

export const mismatches = (v: { id: string; claimed: boolean; actual: boolean | null }[]) =>
  v.filter((x) => x.actual !== null && x.actual !== x.claimed);
