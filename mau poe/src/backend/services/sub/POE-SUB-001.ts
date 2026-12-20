import { defineService } from "../../core/service";

export interface ReadinessFacts {
  unitsTotal: number;
  unitsWithAnyEvidence: number;
  requiredCriteriaUnmapped: number;
  requiredDeclarationsMissing: number;
  folioSectionsIncomplete: number;
  qualityWarningsUnreviewed: number;
  openReturns: number;
  evidenceStillDraft: number;
  learnerConfirmedOwnWork: boolean;
}
export interface ReadinessItem {
  id: string;
  label: string;
  passed: boolean;
  blocking: boolean;
  detail: string;
}
export interface ReadinessOutput {
  items: ReadinessItem[];
  ready: boolean;
  blockingCount: number;
  advisoryCount: number;
}

/** Builds the learner-facing readiness checklist from portfolio facts; blocking items stop submission, advisory ones only warn. */
export default defineService<{ facts: ReadinessFacts }, ReadinessOutput>(
  {
    code: "POE-SUB-001",
    name: "Provide a portfolio readiness checklist",
    roles: ["student", "trainer", "internal_assessor", "programme_coordinator"],
  },
  ({ facts: f }) => {
    const items: ReadinessItem[] = [
      {
        id: "units",
        label: "Every unit has evidence",
        passed: f.unitsWithAnyEvidence >= f.unitsTotal,
        blocking: true,
        detail: `${f.unitsWithAnyEvidence} of ${f.unitsTotal} units`,
      },
      {
        id: "mapped",
        label: "All required criteria are mapped",
        passed: f.requiredCriteriaUnmapped === 0,
        blocking: true,
        detail: `${f.requiredCriteriaUnmapped} unmapped`,
      },
      {
        id: "declarations",
        label: "Required declarations are signed",
        passed: f.requiredDeclarationsMissing === 0,
        blocking: true,
        detail: `${f.requiredDeclarationsMissing} missing`,
      },
      {
        id: "sections",
        label: "Folio sections are complete",
        passed: f.folioSectionsIncomplete === 0,
        blocking: true,
        detail: `${f.folioSectionsIncomplete} incomplete`,
      },
      {
        id: "returns",
        label: "No evidence is waiting to be corrected",
        passed: f.openReturns === 0,
        blocking: true,
        detail: `${f.openReturns} returned`,
      },
      {
        id: "own_work",
        label: "You confirm this is your own work",
        passed: f.learnerConfirmedOwnWork,
        blocking: true,
        detail: f.learnerConfirmedOwnWork ? "confirmed" : "not confirmed",
      },
      {
        id: "warnings",
        label: "Quality warnings have been looked at",
        passed: f.qualityWarningsUnreviewed === 0,
        blocking: false,
        detail: `${f.qualityWarningsUnreviewed} unreviewed`,
      },
      {
        id: "drafts",
        label: "No draft evidence left behind",
        passed: f.evidenceStillDraft === 0,
        blocking: false,
        detail: `${f.evidenceStillDraft} draft item(s) will not be submitted`,
      },
    ];
    const blockingCount = items.filter((i) => !i.passed && i.blocking).length;
    return {
      items,
      ready: blockingCount === 0,
      blockingCount,
      advisoryCount: items.filter((i) => !i.passed && !i.blocking).length,
    };
  },
);
