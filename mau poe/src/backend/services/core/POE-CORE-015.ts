import { defineService } from "../../core/service";
export interface Src {
  sections: Array<{
    key: string;
    title: string;
    mandatory: boolean;
    evidenceIds?: string[];
    reflections?: string[];
    annotations?: string[];
  }>;
  unitIds: string[];
}
/** Clone structure only. Evidence, reflections and annotations (private to the source learner) are always dropped and counted. */
export default defineService<
  { source: Src },
  {
    structure: Array<{ key: string; title: string; mandatory: boolean }>;
    unitIds: string[];
    dropped: { evidence: number; reflections: number; annotations: number };
  }
>(
  {
    code: "POE-CORE-015",
    name: "Support portfolio cloning from templates without copying another learner's private evidence",
    roles: ["programme_coordinator", "trainer", "institution_admin"],
  },
  ({ source }) => ({
    structure: source.sections.map(({ key, title, mandatory }) => ({ key, title, mandatory })),
    unitIds: [...source.unitIds],
    dropped: source.sections.reduce(
      (a, s) => ({
        evidence: a.evidence + (s.evidenceIds?.length ?? 0),
        reflections: a.reflections + (s.reflections?.length ?? 0),
        annotations: a.annotations + (s.annotations?.length ?? 0),
      }),
      { evidence: 0, reflections: 0, annotations: 0 },
    ),
  }),
);
