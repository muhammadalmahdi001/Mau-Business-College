import { defineService } from "../../core/service";

export interface MappingRow {
  criterionCode: string;
  unitCode: string;
  evidenceFolioRef: string;
  evidenceTitle: string;
  mappedBy: string;
  mappedAt: string;
  rationale?: string;
}
export interface MappingExportOutput {
  csv: string;
  rowCount: number;
  unmappedRequired: string[];
  criteriaCovered: number;
  guardedCells: number;
}

const HEAD = [
  "Unit",
  "Criterion",
  "Evidence ref",
  "Evidence title",
  "Mapped by",
  "Mapped at",
  "Rationale",
];
let guarded = 0;
const cell = (v: string): string => {
  let s = v ?? "";
  if (/^[=+\-@\t\r]/.test(s)) {
    s = "'" + s;
    guarded++;
  }
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** Exports competency mappings as CSV in unit/criterion order: quoted per RFC 4180, with cells that could run as spreadsheet formulas neutralised, and a list of required criteria with no mapping. */
export default defineService<
  {
    mappings: MappingRow[];
    criteria: Array<{ code: string; unitCode: string; required: boolean }>;
  },
  MappingExportOutput
>(
  {
    code: "POE-STO-010",
    name: "Include competency mappings in exports",
    roles: [
      "qa_officer",
      "internal_verifier",
      "registrar",
      "programme_coordinator",
      "auditor",
      "internal_assessor",
    ],
  },
  ({ mappings, criteria }) => {
    guarded = 0;
    const sorted = [...mappings].sort(
      (a, b) =>
        a.unitCode.localeCompare(b.unitCode, undefined, { numeric: true }) ||
        a.criterionCode.localeCompare(b.criterionCode, undefined, { numeric: true }) ||
        a.evidenceFolioRef.localeCompare(b.evidenceFolioRef, undefined, { numeric: true }),
    );
    const lines = [
      HEAD.map(cell).join(","),
      ...sorted.map((m) =>
        [
          m.unitCode,
          m.criterionCode,
          m.evidenceFolioRef,
          m.evidenceTitle,
          m.mappedBy,
          m.mappedAt,
          m.rationale ?? "",
        ]
          .map(cell)
          .join(","),
      ),
    ];
    const mapped = new Set(mappings.map((m) => m.criterionCode));
    return {
      csv: lines.join("\r\n") + "\r\n",
      rowCount: sorted.length,
      unmappedRequired: criteria
        .filter((c) => c.required && !mapped.has(c.code))
        .map((c) => c.code)
        .sort(),
      criteriaCovered: criteria.filter((c) => mapped.has(c.code)).length,
      guardedCells: guarded,
    };
  },
);
